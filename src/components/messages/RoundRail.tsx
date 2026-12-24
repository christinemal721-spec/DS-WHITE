import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { openSessionAt } from '../../services/chat/store.js'
import type { Message } from '../../services/chat/types.js'
import { useSettings } from '../../services/settings.js'
import { roundIndex, previewText, previewTime } from './roundIndex.js'
import styles from './RoundRail.module.css'

export function RoundRail({
  messages,
  sessionId,
  getScrollEl,
}: {
  messages: Message[]
  sessionId: string
  getScrollEl: () => HTMLElement | null
}) {
  const en = useSettings((s) => s.locale === 'en-US')
  const { rounds, index } = useMemo(() => roundIndex(messages), [messages])
  const rail = useRef<HTMLDivElement>(null)
  const drag = useRef<number | null>(null)
  const [current, setCurrent] = useState(0)
  const [preview, setPreview] = useState<number | null>(null)
  const fine = useRef<{ y: number; i: number }>()
  const pending = useRef<number>()
  const last = rounds.length - 1
  const selected = Math.min(preview ?? current, last)
  const count = Math.min(31, rounds.length)
  const fraction = selected / Math.max(1, last)
  const active = Math.round(fraction * (count - 1))
  useLayoutEffect(() => {
    const el = getScrollEl()
    const anchor = rail.current?.parentElement
    if (!el || !anchor || last < 1) return
    const column = el.querySelector<HTMLElement>('[data-ocean-column]')
    const bounds = anchor.parentElement!
    const resize = new ResizeObserver(() => {
      anchor.style.setProperty('--rail-space', bounds.clientHeight + 'px')
      schedule()
    })
    // Read only the few nodes needed to locate the reading line, once per frame.
    let nodes = column?.querySelectorAll<HTMLElement>('[data-msg]')
    const observer = new MutationObserver(() => {
      nodes = column?.querySelectorAll<HTMLElement>('[data-msg]')
      schedule()
    })
    if (column) observer.observe(column, { childList: true, subtree: false })
    let frame = 0
    function update() {
      frame = 0
      if (!el || !column) return
      if (!nodes?.length) return
      const y = el.getBoundingClientRect().top + Math.max(86, el.clientHeight * 0.21)
      let lo = 0,
        hi = nodes.length - 1
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2)
        if (nodes[mid].getBoundingClientRect().bottom < y) lo = mid + 1
        else hi = mid
      }
      const node = nodes[lo]
      const value = index.get(node.dataset.msg ?? '')
      const tail = nodes[nodes.length - 1]
      const atEnd =
        el.scrollHeight - el.clientHeight - el.scrollTop < 3 &&
        index.get(tail.dataset.msg ?? '') === last
      if (atEnd) setCurrent(last)
      else if (value !== undefined) setCurrent(value)
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(update)
    }
    resize.observe(bounds)
    if (column) resize.observe(column)
    el.addEventListener('scroll', schedule, { passive: true })
    schedule()
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      resize.disconnect()
      el.removeEventListener('scroll', schedule)
    }
  }, [getScrollEl, index, last])
  useLayoutEffect(() => () => cancelAnimationFrame(pending.current ?? 0), [])
  if (last < 1) return null
  const at = (y: number, x: number) => {
    const box = rail.current!.getBoundingClientRect()
    const direct = Math.round(
      last * Math.max(0, Math.min(1, (y - box.top - 10) / Math.max(1, box.height - 20)))
    )
    if (drag.current !== null && last > 30 && x < box.left - 44) {
      fine.current ??= { y, i: direct }
      return Math.min(last, Math.max(0, fine.current.i + Math.round((y - fine.current.y) / 6)))
    }
    fine.current = undefined
    return direct
  }
  const show = (y: number, x: number) => {
    if (pending.current) cancelAnimationFrame(pending.current)
    pending.current = requestAnimationFrame(() => {
      if (rail.current) setPreview(at(y, x))
    })
  }
  const hide = () => {
    fine.current = undefined
    cancelAnimationFrame(pending.current ?? 0)
    setPreview(null)
  }
  const go = (i: number) => {
    hide()
    setCurrent(i)
    openSessionAt(sessionId, rounds[i].user.id)
  }
  const round = rounds[selected]
  const text = preview === null ? null : previewText(round, en)
  const time = text ? previewTime(round, en) : undefined
  return (
    <div
      ref={rail}
      data-round-rail=""
      style={{ '--rail-length': Math.min(310, 60 + count * 11) + 'px' } as React.CSSProperties}
      className={styles.rail}
      role="slider"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={en ? 'Conversation rounds' : '对话轮次'}
      aria-valuemin={1}
      aria-valuemax={last + 1}
      aria-valuenow={selected + 1}
      aria-valuetext={
        text ? [selected + 1 + ' / ' + (last + 1), time, text.user].filter(Boolean).join(' ') : undefined
      }
      data-active={preview !== null ? '' : undefined}
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return
        e.stopPropagation()
        drag.current = e.pointerId
        e.currentTarget.setPointerCapture(e.pointerId)
        show(e.clientY, e.clientX)
      }}
      onPointerMove={(e) => {
        if (drag.current === e.pointerId || (!e.buttons && e.pointerType === 'mouse'))
          show(e.clientY, e.clientX)
      }}
      onPointerLeave={() => {
        if (drag.current === null) hide()
      }}
      onPointerCancel={() => {
        drag.current = null
        hide()
      }}
      onLostPointerCapture={() => {
        drag.current = null
        hide()
      }}
      onPointerUp={(e) => {
        if (drag.current === e.pointerId) {
          go(at(e.clientY, e.clientX))
          drag.current = null
        }
      }}
      onBlur={hide}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          hide()
          return
        }
        const keys: Record<string, number> = {
          ArrowUp: selected - 1,
          ArrowDown: selected + 1,
          Home: 0,
          End: last,
          PageUp: selected - 10,
          PageDown: selected + 10,
        }
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          go(selected)
        } else if (Object.hasOwn(keys, e.key)) {
          e.preventDefault()
          setPreview(Math.min(last, Math.max(0, keys[e.key])))
        }
      }}
    >
      <div className={styles.track}>
        {Array.from({ length: count }, (_, i) => (
          <i
            key={i}
            style={{ top: (100 * i) / (count - 1) + '%' }}
            data-distance={Math.min(3, Math.abs(active - i))}
          />
        ))}
        <div className={styles.pin} style={{ top: fraction * 100 + '%' }}>
          <div className={styles.preview} aria-hidden="true">
            {text && (
              <>
                <div className={styles.meta}>
                  {time && (
                    <time className={styles.time} dateTime={new Date(round.user.createdAt).toISOString()}>
                      {time}
                    </time>
                  )}
                  <div className={styles.number}>
                    {selected + 1} / {last + 1}
                  </div>
                </div>
                <strong>{text.user}</strong>
                <span>{text.ai}</span>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
