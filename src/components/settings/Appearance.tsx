import { openDB } from 'idb'
import { create } from 'zustand'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useSettings } from '../../services/settings.js'
import { useTranslate } from '../../i18n/index.js'
import './appearance.css'

const key = 'chat-demo:appearance-v1'
const defaults = { image: 60, bubble: 100, input: 100 }
type Layer = keyof typeof defaults
function initial() {
  const state = { ...defaults }
  try {
    const data = JSON.parse(localStorage.getItem(key) || '{}')
    for (const field of Object.keys(state) as Layer[]) {
      const n = data[field]
      if (Number.isInteger(n) && n < 101 && n >= (field === 'image' ? 0 : 20)) {
        state[field] = n
      }
    }
  } catch {
    /* Use defaults in private mode. */
  }
  return state
}
const useLook = create(() => ({ ...initial(), url: '', busy: false }))
const photos = () =>
  openDB('dswhite-appearance', 1, {
    upgrade(db) {
      db.createObjectStore('images')
    },
  })
let revision = 0
function display(blob?: Blob) {
  const prev = useLook.getState().url
  useLook.setState({ url: blob ? URL.createObjectURL(blob) : '' })
  if (prev) {
    URL.revokeObjectURL(prev)
  }
}
async function restore() {
  const id = revision
  const db = await photos()
  try {
    const blob = await db.get('images', 'background')
    if (blob instanceof Blob && revision === id) {
      display(blob)
    }
  } finally {
    db.close()
  }
}
async function replace(file?: File) {
  revision++
  useLook.setState({ busy: true })
  try {
    if (file) {
      const img = new Image()
      img.src = URL.createObjectURL(file)
      try {
        await img.decode()
      } finally {
        URL.revokeObjectURL(img.src)
      }
    }
    const db = await photos()
    try {
      if (file) {
        await db.put('images', file, 'background')
      } else {
        await db.delete('images', 'background')
      }
      display(file)
    } finally {
      db.close()
    }
  } finally {
    useLook.setState({ busy: false })
  }
}
export function Background() {
  const { url, image, bubble, input } = useLook()
  useEffect(() => {
    void restore().catch(() => {})
  }, [])
  useEffect(() => {
    const style = document.body.style
    style.setProperty('--gm-bubble', String(bubble / 100))
    style.setProperty('--gm-input', input + '%')
    document.body.toggleAttribute('data-gm-input', input !== 100)
    document.body.toggleAttribute('data-gm-photo', !!url && image > 0)
  }, [bubble, input, image, url])
  return url && image > 0 ? (
    <img alt="" className="gm-photo gm-chat-photo" src={url} style={{ opacity: image / 100 }} />
  ) : null
}
export function Appearance({ children }: { children: ReactNode }) {
  const t = useTranslate()
  const en = useSettings((s) => s.locale) === 'en-US'
  const look = useLook()
  const picker = useRef<HTMLInputElement>(null)
  const [error, report] = useState('')
  const change = async (file?: File) => {
    report('')
    if (
      file &&
      (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type) ||
        file.size > 20 * 1024 * 1024)
    ) {
      report(
        en
          ? 'Choose a PNG, JPEG, WebP or GIF up to 20 MB.'
          : '请选择不超过 20 MB 的 PNG、JPEG、WebP 或 GIF 图片。'
      )
      return
    }
    try {
      await replace(file)
    } catch {
      report(
        en ? 'Could not read or save this image.' : '图片读取或保存失败，请检查图片和本地空间。'
      )
    }
  }
  const slider = (field: Layer, label: string) => (
    <label className="pref-size">
      {label}
      <span>{look[field]}%</span>
      <input
        type="range"
        aria-label={label}
        data-no-sheet-drag
        min={field === 'image' ? 0 : 20}
        max={100}
        step={5}
        value={look[field]}
        aria-valuetext={look[field] + '%'}
        onChange={(e) => {
          useLook.setState({ [field]: Number(e.target.value) })
          const { image, bubble, input } = useLook.getState()
          try {
            localStorage.setItem(key, JSON.stringify({ image, bubble, input }))
          } catch {
            report(en ? 'Changes apply to this session only.' : '当前设置仅本次生效。')
          }
        }}
      />
    </label>
  )
  return (
    <div className="gm-look">
      <div className="gm-pick">
        {en ? 'Background' : '背景图'}
        <input
          ref={picker}
          type="file"
          hidden
          accept="image/png,image/jpeg,image/webp,image/gif"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) {
              void change(f)
            }
          }}
        />
        {look.url && (
          <button type="button" disabled={look.busy} onClick={() => void change()}>
            {en ? 'Remove' : '移除'}
          </button>
        )}
        <button type="button" disabled={look.busy} onClick={() => picker.current?.click()}>
          {look.url ? (en ? 'Replace' : '更换') : en ? 'Choose image' : '选择图片'}
        </button>
      </div>
      {error && <small role="alert">{error}</small>}
      <div className="gm-sample" aria-hidden="true">
        {look.url && (
          <img alt="" className="gm-photo" src={look.url} style={{ opacity: look.image / 100 }} />
        )}
        <div className="gm-example">{t('fontPreview')}</div>
        <div className="gm-field">
          {en ? 'I’m here.' : '我在。'}
          <span>↑</span>
        </div>
      </div>
      {children}
      {look.url && slider('image', en ? 'Background opacity' : '背景图透明度')}
      {slider('bubble', en ? 'Bubble opacity' : '气泡透明度')}
      {slider('input', en ? 'Input opacity' : '输入框透明度')}
      <small>
        {en
          ? 'Images stay on this device. Text and icons stay opaque.'
          : '图片仅保存在本机。透明度不影响文字和图标。'}
      </small>
    </div>
  )
}
