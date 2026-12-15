import clsx from 'clsx'
import { useEffect, useMemo, useState } from 'react'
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
  IconChevronRightOutline14,
  IconRefreshOutline16,
  IconSearchOutline16,
} from '../base/icons.js'
import { showToast } from '../base/toastState.js'
import styles from './Settings.module.css'

/** 独立的模型选择面板：搜索、按厂商折叠、确认后才写入设置 */
export const ModelPicker = ({ onClose }: { onClose: () => void }) => {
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
    group.key === TOOLS_GROUP_KEY ? t('modelToolsGroup') : group.label

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase()
    const all = groupModels(ids)
    if (!q) {
      return all
    }
    return all.flatMap((group) => {
      const label = group.key === TOOLS_GROUP_KEY ? t('modelToolsGroup') : group.label
      const labelMatch = label.toLowerCase().includes(q)
      const models = labelMatch
        ? group.models
        : group.models.filter(
            (entry) =>
              entry.name.toLowerCase().includes(q) || entry.id.toLowerCase().includes(q)
          )
      return models.length > 0 ? [{ ...group, models }] : []
    })
  }, [ids, query, t])

  const isGroupOpen = (key: string) => {
    if (query.trim()) {
      return true
    }
    return toggledGroups[key] ?? key === currentGroupKey
  }

  const toggleGroup = (key: string) => {
    setToggledGroups((prev) => ({
      ...prev,
      [key]: !(prev[key] ?? key === currentGroupKey),
    }))
  }

  const confirm = () => {
    if (!draftModel || draftModel === model) {
      return
    }
    setModel(draftModel)
    showToast(t('modelSaved'))
    onClose()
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
      title={t('modelPickerTitle')}
      closable
      motion="sheet"
      className={styles.modelPickerDialog}
      mainClassName={styles.modelPickerMain}
      onClose={onClose}
      footer={
        <>
          <span className={styles.pickerSelected} title={modelDisplayName(draftModel)}>
            {modelDisplayName(draftModel)}
          </span>
          <Button variant="outlined" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button disabled={!draftModel || draftModel === model} onClick={confirm}>
            {t('confirm')}
          </Button>
        </>
      }
    >
      <div className={styles.pickerToolbar}>
        <div className={styles.pickerSearch}>
          <IconSearchOutline16 />
          <input
            type="search"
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
      <div className={styles.pickerSource}>{t('settingsModelNote', { url: `${source}/models` })}</div>
      {groups.length > 0 ? (
        <div className={styles.pickerGroups}>
          {groups.map((group) => {
            const open = isGroupOpen(group.key)
            const isToolGroup = group.key === TOOLS_GROUP_KEY
            return (
              <div key={group.key} className={styles.modelGroup}>
                <button
                  type="button"
                  className={styles.modelGroupHead}
                  aria-expanded={open}
                  onClick={() => toggleGroup(group.key)}
                >
                  <span className={styles.modelGroupName}>{labelOf(group)}</span>
                  <span className={styles.modelGroupMeta}>
                    <span className={styles.modelGroupCount}>{group.models.length}</span>
                    {open ? <IconChevronDownOutline14 /> : <IconChevronRightOutline14 />}
                  </span>
                </button>
                {open ? (
                  <div className={styles.modelGroupList}>
                    {group.models.map((entry) => (
                      <button
                        key={entry.id}
                        type="button"
                        title={isToolGroup ? t('modelToolsDisabled') : undefined}
                        disabled={isToolGroup}
                        className={clsx(
                          styles.modelChoice,
                          draftModel === entry.id && styles.modelChoiceActive
                        )}
                        onClick={() => setDraftModel(entry.id)}
                      >
                        <span className={styles.modelChoiceName}>{entry.name}</span>
                        {entry.recommended ? (
                          <span className={styles.modelRecommended}>{t('modelRecommended')}</span>
                        ) : null}
                        {entry.pro ? <span className={styles.modelPro}>Pro</span> : null}
                        {draftModel === entry.id ? <IconCheckOutline16 /> : null}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>
      ) : (
        <div className={styles.pickerStatus}>{emptyText}</div>
      )}
    </Modal>
  )
}
