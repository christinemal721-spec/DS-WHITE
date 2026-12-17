import { type ReactNode, useEffect, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { useModels } from '../../services/models.js'
import { isRecommendedModel, modelDisplayName } from '../../services/modelGroups.js'
import {
  resolveApiBase,
  setApiBaseUrl,
  setApiKey,
  setApiSource,
  useSettings,
  type ApiSource,
} from '../../services/settings.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { Select } from '../base/Select.js'
import { ModelPicker } from './ModelPicker.js'
import styles from './Settings.module.css'

/** API 来源 + 当前模型；模型列表放在独立的选择面板里。 */
export const ApiEndpointField = ({
  keyField,
  onSourceSwitched,
}: {
  keyField: ReactNode
  onSourceSwitched?: () => void
}) => {
  const t = useTranslate()
  const source = useSettings((state) => state.apiSource)
  const baseUrl = useSettings((state) => state.apiBaseUrl)
  const apiKey = useSettings((state) => state.apiKey)
  const model = useSettings((state) => state.model)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pendingSource, setPendingSource] = useState<ApiSource | null>(null)

  const sourceLabel = (value: ApiSource) =>
    t(
      value === 'deepseek'
        ? 'settingsApiSourceDeepseek'
        : value === 'siliconflow'
          ? 'settingsApiSourceSiliconflow'
          : 'settingsApiSourceCustom'
    )

  const confirmSourceSwitch = () => {
    if (!pendingSource) {
      return
    }
    const next = pendingSource
    setPendingSource(null)
    setPickerOpen(false)
    // 不同来源的 Key 不通用：切换后必须重新输入
    setApiKey(null)
    setApiSource(next)
    useModels.setState({ ids: [], loading: false, error: null, loadedKey: '' })
    onSourceSwitched?.()
  }

  // Custom URL edits reload on blur, never on every keystroke.
  useEffect(() => {
    if (
      source !== 'deepseek' &&
      apiKey &&
      (source !== 'custom' || useSettings.getState().apiBaseUrl.trim())
    ) {
      void useModels.getState().load()
    }
  }, [apiKey, source])

  const currentBase = resolveApiBase(useSettings.getState())

  const modelField = (
    <>
      <div className={styles.modelRow}>
        <div className={styles.label}>{t('settingsModel')}</div>
        <Button variant="outlined" size="m" onClick={() => setPickerOpen(true)}>
          {t('settingsModelChange')}
        </Button>
      </div>
      <div className={styles.currentModel}>
        <span
          className={styles.currentModelName}
          title={modelDisplayName(model, source === 'siliconflow')}
        >
          {modelDisplayName(model, source === 'siliconflow')}
        </span>
        {isRecommendedModel(model, source === 'siliconflow') ? (
          <span className={styles.modelRecommended}>{t('modelRecommended')}</span>
        ) : null}
      </div>
      {pickerOpen ? <ModelPicker onClose={() => setPickerOpen(false)} /> : null}
    </>
  )

  return (
    <>
      <div className={styles.cell}>
        <div className={styles.apiKey}>
          <div className={styles.label}>{t('settingsApiSource')}</div>
          <Select
            ariaLabel={t('settingsApiSource')}
            value={source}
            options={[
              { value: 'deepseek', label: t('settingsApiSourceDeepseek') },
              { value: 'siliconflow', label: t('settingsApiSourceSiliconflow') },
              { value: 'custom', label: t('settingsApiSourceCustom') },
            ]}
            onChange={(value) => {
              const next = value as ApiSource
              if (next !== source) {
                setPendingSource(next)
              }
            }}
          />
          {source === 'custom' ? (
            <>
              <div className={styles.label}>{t('settingsApiBaseUrl')}</div>
              <div className={styles.apiKeyInput}>
                <input
                  type="url"
                  inputMode="url"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder={t('settingsApiBaseUrlPlaceholder')}
                  value={baseUrl}
                  onChange={(event) => setApiBaseUrl(event.target.value)}
                  onBlur={() => {
                    if (apiKey && baseUrl.trim()) {
                      void useModels.getState().load(true)
                    }
                  }}
                />
              </div>
            </>
          ) : (
            <div className={styles.description}>
              {t('settingsApiSourceAddress', { url: currentBase })}
            </div>
          )}
          {pendingSource ? (
            <Modal
              title={t('settingsApiSourceSwitchTitle')}
              closable
              motion="pop"
              onClose={() => setPendingSource(null)}
              footer={
                <>
                  <Button variant="outlined" onClick={() => setPendingSource(null)}>
                    {t('cancel')}
                  </Button>
                  <Button onClick={confirmSourceSwitch}>
                    {t('settingsApiSourceSwitchConfirm')}
                  </Button>
                </>
              }
            >
              <div className={styles.description}>
                {t('settingsApiSourceSwitchDescription', { source: sourceLabel(pendingSource) })}
              </div>
            </Modal>
          ) : null}
          {source === 'deepseek' ? (
            <div className={styles.description}>
              {t('settingsDeepseekFixedModel', { model: modelDisplayName(model) })}
            </div>
          ) : source === 'custom' ? (
            modelField
          ) : null}
        </div>
      </div>
      {keyField}
      {source === 'siliconflow' ? (
        <div className={styles.cell}>
          <div className={styles.apiKey}>{modelField}</div>
        </div>
      ) : null}
    </>
  )
}
