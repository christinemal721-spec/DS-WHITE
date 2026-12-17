/* WHITE PWA shell cache. API requests are never cached; only same-origin app assets. */
const PREFIX = 'white-pwa-'
const CACHE = PREFIX + 'v97'
const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/ocean-192.png?v=midnight',
  './icons/ocean-512.png?v=midnight',
  './icons/ocean-180.png?v=midnight',
]

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL.map((path) => new Request(path, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  )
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
    event.respondWith(
      fetch(request, { cache: 'no-cache' })
        .then((response) => {
          if (response.ok) {
            const copy = response.clone()
            caches.open(CACHE).then((cache) => cache.put('./index.html', copy))
          }
          return response
        })
        .catch(() =>
          caches.open(CACHE).then((cache) => cache.match('./index.html').then((cached) => cached || cache.match('./')))
        )
    )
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
