import clsx from 'clsx'
import { useEffect, useMemo, useRef, useState, useLayoutEffect, type CSSProperties } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { useModels } from '../../services/models.js'
import {
  groupModels,
  modelDisplayName,
  TOOLS_GROUP_KEY,
  type ModelGroup,
} from '../../services/modelGroups.js'
import { resolveApiBase, setModel, useSettings } from '../../services/settings.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { Modal } from '../base/Modal.js'
import {
  IconCheckOutline16,
  IconChevronDownOutline14,
  IconRefreshOutline16,
  IconSearchOutline16,
} from '../base/icons.js'
import { ModelMark } from './ModelMark.js'
import { libraryKey, readList, saveList, rememberModel } from './modelLibrary.js'
import { supportsVision } from '../../services/modelCapabilities.js'
import { haptic } from '../../utils/haptic.js'
import { useIsMobile } from '../../app/viewport.js'
import './library.css'
import styles from './Settings.module.css'

/** 独立的模型选择面板：搜索、按厂商折叠，聊天页即时切换，设置页确认后生效 */
export const ModelPicker = ({ onClose, anchor }: { onClose: () => void; anchor?: HTMLElement }) => {
  const mobile = useIsMobile()
  const quick = !!anchor
  const [expanded, expand] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const [position, place] = useState<CSSProperties>({})
  const sourceType = useSettings((state) => state.apiSource)
  const silicon = sourceType === 'siliconflow'
  const starKey = libraryKey('stars')
  const [stars, setStars] = useState(() => readList(starKey))
  const [recent] = useState(() => readList(libraryKey('recent')))
  useLayoutEffect(() => {
    const viewport = window.visualViewport
    const move = () => {
      const h = viewport?.height ?? innerHeight
      if (mobile) {
        place({
          maxHeight: Math.max(160, h - 12),
          marginBottom: Math.max(0, innerHeight - h - (viewport?.offsetTop ?? 0)),
        })
      } else if (anchor) {
        const r = anchor.getBoundingClientRect()
        const above = r.top > h - r.bottom
        place({
          position: 'fixed',
          left: Math.max(14, Math.min(innerWidth - 394, r.left)),
          width: 380,
          height: Math.min(490, (above ? r.top : h - r.bottom) - 26),
          ...(above ? { bottom: h - r.top + 10 } : { top: r.bottom + 10 }),
          transformOrigin: above ? 'left bottom' : 'left top',
        })
      } else {
        place({})
      }
    }
    move()
    viewport?.addEventListener('resize', move)
    window.addEventListener('resize', move)
    return () => {
      viewport?.removeEventListener('resize', move)
      window.removeEventListener('resize', move)
    }
  }, [anchor, mobile])
  const t = useTranslate()
  const model = useSettings((state) => state.model)
  const apiKey = useSettings((state) => state.apiKey)
  const ids = useModels((state) => state.ids)
  const loading = useModels((state) => state.loading)
  const error = useModels((state) => state.error)

  const [query, setQuery] = useState('')
  const [draftModel, setDraftModel] = useState(model)
  const [toggledGroups, setToggledGroups] = useState<Record<string, boolean>>({})

  useEffect(() => {
    const settings = useSettings.getState()
    if (settings.apiKey && (settings.apiSource !== 'custom' || settings.apiBaseUrl.trim())) {
      void useModels.getState().load()
    }
  }, [])

  useEffect(() => {
    setDraftModel(model)
  }, [model])

  const currentGroupKey = useMemo(() => groupModels([model])[0]?.key, [model])

  const labelOf = (group: ModelGroup) =>
    group.key === TOOLS_GROUP_KEY
      ? t('modelToolsGroup')
      : group.key === '__other__'
        ? t('modelOtherGroup')
        : group.label

  const catalog = useMemo(
    () => groupModels(ids, silicon).filter((g) => !quick || g.key !== TOOLS_GROUP_KEY),
    [ids, silicon, quick]
  )
  const groups = useMemo(() => {
    const normalize = (value: string) => value.toLowerCase().replace(/[\s._/-]/g, '')
    const q = normalize(query)
    const all = catalog
    if (!q) {
      return all
    }
    return all.flatMap((group) => {
      const label =
        group.key === TOOLS_GROUP_KEY
          ? t('modelToolsGroup')
          : group.key === '__other__'
            ? t('modelOtherGroup')
            : group.label
      const labelMatch = normalize(label).includes(q)
      const models = labelMatch
        ? group.models
        : group.models.filter(
            (entry) => normalize(entry.name).includes(q) || normalize(entry.id).includes(q)
          )
      return models.length > 0 ? [{ ...group, models }] : []
    })
  }, [catalog, query, t])

  const isGroupOpen = (key: string) => {
    if (query.trim()) {
      return true
    }
    return toggledGroups[key] ?? key === currentGroupKey
  }

  // Lazy-mount long lists, retain previously visited groups for a smooth close.
  const [visited, visit] = useState<Set<string>>(() => new Set())
  const toggleGroup = (key: string) => {
    visit((prev) => new Set(prev).add(key))
    setToggledGroups((prev) => ({
      ...prev,
      [key]: !(prev[key] ?? key === currentGroupKey),
    }))
  }

  const commit = (id: string) => {
    if (!id) {
      return
    }
    if (id !== model) {
      setModel(id)
      haptic()
    }
    rememberModel(id)
    onClose()
  }
  const choose = (id: string) => (quick ? commit(id) : setDraftModel(id))

  useLayoutEffect(() => {
    const root = list.current
    if (!root) {
      return
    }
    root.scrollTop = 0
    if (!query) {
      const item = root.querySelector<HTMLElement>('[aria-pressed="true"][data-model]')
      if (item) {
        const distance = item.getBoundingClientRect().top - root.getBoundingClientRect().top
        if (distance > root.clientHeight - item.offsetHeight) {
          root.scrollTop = distance - root.clientHeight / 3
        }
      }
    }
  }, [ids, model, query, quick])

  const entries = useMemo(
    () =>
      new Map(groups.flatMap((g) => g.models.map((m) => [m.id, { entry: m, group: g }] as const))),
    [groups]
  )
  const row = (id: string, shortcut = false) => {
    const item = entries.get(id)
    if (!item) {
      return null
    }
    const { entry, group } = item
    const disabled = group.key === TOOLS_GROUP_KEY
    const starred = stars.includes(id)
    const active = draftModel === id
    return (
      <div key={id} className={clsx('wm-row', active && 'wm-current')}>
        <button
          type="button"
          className="wm-choose"
          data-model={id}
          aria-pressed={active}
          disabled={disabled}
          title={disabled ? t('modelToolsDisabled') : id}
          onClick={() => choose(id)}
        >
          {shortcut && <ModelMark vendor={group.key} />}
          <span className="wm-details">
            <span className="wm-name">{entry.name}</span>
            <span className="wm-badges">
              {entry.pro && <span className={styles.modelPro}>Pro</span>}
              {!disabled && supportsVision(id) && (
                <span className="wm-vision">{t('visionLabel')}</span>
              )}
            </span>
            {!quick ? <small>{id}</small> : shortcut && <small>{group.label}</small>}
          </span>
          {active && <IconCheckOutline16 />}
        </button>
        {!disabled && (
          <button
            type="button"
            className="wm-star"
            aria-pressed={starred}
            aria-label={(starred ? t('unstarModel') : t('starModel')) + ' ' + id}
            onClick={() => {
              const next = starred ? stars.filter((x) => x !== id) : [id, ...stars]
              saveList(starKey, next)
              setStars(next)
              haptic()
            }}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinejoin="round"
              fill={starred ? 'currentColor' : 'none'}
            >
              <path d="m12 3 2.9 5.86 6.47.94-4.68 4.56 1.1 6.44L12 17.76 6.21 20.8l1.1-6.44L2.63 9.8l6.47-.94Z" />
            </svg>
          </button>
        )}
      </div>
    )
  }
  const shortcuts = (items: string[], label: string) => {
    const visible = items.filter(
      (id) => entries.has(id) && entries.get(id)?.group.key !== TOOLS_GROUP_KEY
    )
    if (query.trim() || !visible.length) {
      return null
    }
    return (
      <section>
        <h4 className="wm-caption">{label}</h4>
        {visible.map((id) => row(id, true))}
      </section>
    )
  }

  const emptyText = loading
    ? t('settingsModelRefreshLoading')
    : error
      ? error
      : query.trim()
        ? t('modelPickerEmpty')
        : !apiKey
          ? t('settingsModelPlaceholder')
          : t('modelListEmpty')

  const source = resolveApiBase(useSettings.getState())

  return (
    <Modal
      style={position}
      onExpand={mobile && quick && !expanded ? () => expand(true) : undefined}
      title={
        <span className="wm-title">
          {t('modelPickerTitle')}
          <small title={source}>
            {silicon ? t('settingsApiSourceSiliconflow')
              : sourceType === 'bailian' ? t('settingsApiSourceBailian')
              : sourceType === 'openrouter' ? t('settingsApiSourceOpenRouter')
              : source.replace(/^https?:\/\//, '')}
          </small>
          {mobile && quick && !expanded && (
            <button type="button" aria-label={t('expandModels')} onClick={() => expand(true)}>
              ↗
            </button>
          )}
        </span>
      }
      closable
      motion="sheet"
      className={clsx(
        styles.modelPickerDialog,
        'wm-picker',
        quick && 'wm-quick',
        expanded && 'wm-expanded'
      )}
      mainClassName={styles.modelPickerMain}
      onClose={onClose}
      footer={
        quick ? null : (
          <>
            <span className={styles.pickerSelected} title={modelDisplayName(draftModel, silicon)}>
              {modelDisplayName(draftModel, silicon)}
            </span>
            <Button variant="outlined" onClick={onClose}>
              {t('cancel')}
            </Button>
            <Button
              disabled={!draftModel || draftModel === model}
              onClick={() => commit(draftModel)}
            >
              {t('confirm')}
            </Button>
          </>
        )
      }
    >
      <div className={styles.pickerToolbar}>
        <div className={styles.pickerSearch}>
          <IconSearchOutline16 />
          <input
            type="search"
            data-no-sheet-drag
            onFocus={() => expand(true)}
            value={query}
            placeholder={t('modelPickerSearch')}
            aria-label={t('modelPickerSearch')}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <IconButton
          size="m"
          tone="primary"
          icon={<IconRefreshOutline16 />}
          tooltip={t('settingsModelRefresh')}
          disabled={loading || !apiKey}
          onClick={() => void useModels.getState().load(true)}
        />
      </div>
      {groups.length > 0 ? (
        <div ref={list} className={styles.pickerGroups}>
          {shortcuts(stars, t('favoriteModels'))}
          {quick &&
            shortcuts(
              recent.filter((id) => !stars.includes(id)),
              t('recentModels')
            )}
          <h4 className="wm-caption">{t('allModels')}</h4>
          {groups.map((group) => {
            const open = isGroupOpen(group.key)
            return (
              <section className="wm-group" key={group.key}>
                <button
                  type="button"
                  className={styles.modelGroupHead}
                  aria-expanded={open}
                  disabled={!!query.trim()}
                  onClick={() => toggleGroup(group.key)}
                >
                  <ModelMark vendor={group.key} />
                  <span className={styles.modelGroupName}>{labelOf(group)}</span>
                  <span className={styles.modelGroupMeta}>
                    {group.models.length}
                    <IconChevronDownOutline14 />
                  </span>
                </button>
                <div className="wm-fold" data-open={open} aria-hidden={!open}>
                  <div className="wm-rows">
                    {(open || visited.has(group.key)) && group.models.map((entry) => row(entry.id))}
                  </div>
                </div>
              </section>
            )
          })}
        </div>
      ) : (
        <div className={styles.pickerStatus}>{emptyText}</div>
      )}
    </Modal>
  )
}
