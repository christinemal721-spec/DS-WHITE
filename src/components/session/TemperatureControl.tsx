import clsx from 'clsx'
import { type CSSProperties, useEffect, useId, useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { setSessionTemperature, useChatStore } from '../../services/chat/store.js'
import { MAX_TEMPERATURE, MIN_TEMPERATURE, normalizeTemperature } from '../../services/chat/temperature.js'
import type { Session } from '../../services/chat/types.js'
import { useSettings } from '../../services/settings.js'
import { IconButton } from '../base/IconButton.js'
import { IconSlidersOutline20 } from '../base/icons.js'
import styles from './TemperatureControl.module.css'

export const TemperatureControl = ({ session, mobile }: { session: Session; mobile?: boolean }) => {
  const t = useTranslate()
  const thinking = useSettings((state) => state.thinking)
  const importing = useChatStore((state) => state.importingHistory)
  const disabled = thinking || importing
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<number>()
  const container = useRef<HTMLDivElement>(null)
  const slider = useRef<HTMLInputElement>(null)
  const id = useId()
  const panelId = `${id}-panel`
  const noteId = `${id}-note`
  const stored = normalizeTemperature(session.temperature)
  const value = draft ?? stored
  const sliderValue = value ?? 1

  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !container.current?.contains(event.target)) {
        setDraft(undefined)
        setOpen(false)
      }
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDraft(undefined)
        setOpen(false)
        container.current?.querySelector('button')?.focus()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  // Native range change commits one storage write after dragging, not one per frame.
  useEffect(() => {
    const input = slider.current
    if (!open || !input || disabled) return
    const commit = () => {
      setSessionTemperature(session.id, input.valueAsNumber)
      setDraft(undefined)
    }
    input.addEventListener('change', commit)
    return () => input.removeEventListener('change', commit)
  }, [open, disabled, session.id])

  useEffect(() => {
    if (disabled) setDraft(undefined)
  }, [disabled])

  return (
    <div className={clsx(styles.control, mobile && styles.mobile)} ref={container}>
      <IconButton
        size="xl"
        tone="primary"
        className={styles.trigger}
        icon={<IconSlidersOutline20 />}
        aria-label={t('temperatureButton')}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => {
          setDraft(undefined)
          setOpen(!open)
        }}
      />
      {open && (
        <div
          className={styles.panel}
          id={panelId}
          role="dialog"
          aria-label={t('temperatureTitle')}
          data-inactive={thinking || undefined}
        >
          <div className={styles.heading}>
            <strong>{t('temperatureTitle')}</strong>
            <span className={styles.scope}>{t('temperatureScope')}</span>
            <span className={styles.readout}>
              {thinking && <small>{t('temperatureInactive')}</small>}
              <output htmlFor={id}>{value === undefined ? t('temperatureDefault') : value.toFixed(1)}</output>
            </span>
          </div>
          <input
            ref={slider}
            id={id}
            className={styles.range}
            type="range"
            min={MIN_TEMPERATURE}
            max={MAX_TEMPERATURE}
            step={0.1}
            value={sliderValue}
            onChange={(event) => setDraft(event.currentTarget.valueAsNumber)}
            disabled={disabled}
            aria-label={t('temperatureTitle')}
            aria-describedby={noteId}
            aria-valuetext={value === undefined ? t('temperatureDefault') : value.toFixed(1)}
            style={{ '--temperature-fill': `${sliderValue * 50}%` } as CSSProperties}
          />
          <div className={styles.scale}><span>0.0</span><span>2.0</span></div>
          <div className={styles.foot}>
            <small id={noteId}>{t('temperatureHint')}</small>
            {!disabled && value !== undefined && (
              <button
                type="button"
                className={styles.reset}
                onClick={() => {
                  setDraft(undefined)
                  setSessionTemperature(session.id, undefined)
                }}
              >
                {t('temperatureReset')}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
