import { useRef, useState } from 'react'
import { playSwitchSound } from '../../utils/sound.js'
import { haptic } from '../../utils/haptic.js'
import './switch.css'

export function Switch({
  label,
  value,
  onChange,
}: {
  label: string
  value: boolean
  onChange: (next: boolean) => void
}) {
  const start = useRef<number | null>(null)
  const dragged = useRef(false)
  const [offset, setOffset] = useState<number>()
  const change = (next: boolean) => {
    if (next !== value) {
      haptic()
      onChange(next)
      playSwitchSound()
    }
  }
  const position = (x: number) =>
    Math.max(0, Math.min(20, (value ? 20 : 0) + x - (start.current ?? x)))
  return (
    <button
      className="white-switch"
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={value}
      data-no-sheet-drag
      data-active={(offset ?? (value ? 20 : 0)) >= 10}
      onPointerDown={(e) => {
        if (e.isPrimary && e.button === 0) {
          start.current = e.clientX
          dragged.current = false
          e.currentTarget.setPointerCapture(e.pointerId)
        }
      }}
      onPointerMove={(e) => {
        if (
          start.current !== null &&
          e.isPrimary &&
          (dragged.current || Math.abs(e.clientX - start.current) > 4)
        ) {
          dragged.current = true
          setOffset(position(e.clientX))
        }
      }}
      onPointerCancel={() => {
        start.current = null
        setOffset(undefined)
      }}
      onPointerUp={(e) => {
        if (e.isPrimary && start.current !== null) {
          if (dragged.current) {
            change(position(e.clientX) >= 10)
          }
          start.current = null
          setOffset(undefined)
        }
      }}
      onClick={(e) => {
        if (!dragged.current || e.detail === 0) {
          change(!value)
        }
        dragged.current = false
      }}
    >
      <span
        style={
          offset === undefined
            ? undefined
            : { transform: 'translateX(' + offset + 'px)', transition: 'none' }
        }
      />
    </button>
  )
}
