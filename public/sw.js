/* WHITE PWA shell cache. API requests are never cached; only same-origin app assets. */
const PREFIX = 'white-pwa-'
const CACHE = PREFIX + 'v102'
const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/ocean-192.png?v=midnight',
  './icons/ocean-512.png?v=midnight',
  './icons/ocean-180.png?v=midnight',
]

// Only publish a cached document after its hashed entry files are available.
async function cacheDocument(cache, response) {
  const html = await response.clone().text()
  const entries = [...html.matchAll(/(?:src|href)=["'](\.?\/?static\/[^"']+\.(?:js|css))["']/g)]
  if (!entries.length) return
  await Promise.all(entries.map(async ([, path]) => {
    const url = new URL(path, self.registration.scope)
    if (!(await cache.match(url))) await cache.add(url)
  }))
  await cache.put('./index.html', response)
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE)
    await cache.addAll(SHELL.map(path => new Request(path, { cache: 'reload' })))
    await cacheDocument(cache, await cache.match('./index.html'))
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key.startsWith(PREFIX) && key !== CACHE).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') {
    return
  }
  const url = new URL(request.url)
  // 同一个域名下可能还部署着 CL WHITE，清理缓存时只删自己前缀的。
  // 只接管同源壳；DeepSeek API 与跨域请求交给网络，避免缓存对话结果。
  if (url.origin !== self.location.origin) {
    return
  }

  // Keep the retired preview URL out of the main offline shell.
  if (url.href.startsWith(new URL('./ocean/', self.registration.scope).href)) return

  if (request.mode === 'navigate') {
    const root = new URL(self.registration.scope)
    if (url.pathname !== root.pathname && url.pathname !== root.pathname + 'index.html') return
    const cache = caches.open(CACHE)
    const cached = cache.then(store => store.match('./index.html')).catch(() => undefined)
    const network = fetch(request, { cache: 'no-cache' })
    // Clone before responding. A slow refresh can finish after the cached launch.
    event.waitUntil(network.then(response => {
      if (!response.ok || response.redirected) return
      const copy = response.clone()
      return cache.then(store => cacheDocument(store, copy))
    }).catch(() => {}))
    const fresh = network.then(async response => response.ok ? response : (await cached) || response)
      .catch(async error => {
        const fallback = await cached
        if (fallback) return fallback
        throw error
      })
    const deadline = new Promise(resolve => setTimeout(resolve, 400))
    event.respondWith(Promise.race([fresh, deadline.then(() => cached).then(hit => hit || fresh)]))
    return
  }

  if (
    url.pathname.includes('/static/') ||
    url.pathname.includes('/icons/') ||
    url.pathname.endsWith('.webmanifest')
  ) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone()
              caches.open(CACHE).then((cache) => cache.put(request, copy))
            }
            return response
          })
      )
    )
  }
})
