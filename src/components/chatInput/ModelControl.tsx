import { manualModel } from '../../services/settings.js'
import { memo, useState } from 'react'
import { Select } from '../base/Select.js'
import { setModel, useSettings } from '../../services/settings.js'
import { groupModels, modelDisplayName } from '../../services/modelGroups.js'
import { useTranslate } from '../../i18n/index.js'
import { haptic } from '../../utils/haptic.js'
import { showToast } from '../base/toastState.js'
import { ModelPicker } from '../settings/ModelPicker.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { ModelMark } from '../settings/ModelMark.js'

export const ModelControl = memo(function ModelControl() {
  const t = useTranslate()
  const model = useSettings((s) => s.model)
  const source = useSettings((s) => s.apiSource)
  const [anchor, open] = useState<HTMLElement>()
  if (manualModel(source)) {
    return (
      <button
        type="button"
        className="wm-trigger"
        aria-label={source === 'ark' ? t('settingsArkModel') : t('settingsCloudModel')}
        title={model || t('settingsArkModel')}
        onClick={() => openSettings('data')}
      >
        <ModelMark vendor={source === 'dashscope' ? 'aliyun' : source} />
      </button>
    )
  }
  if (source !== 'deepseek') {
    const label = modelDisplayName(model, source === 'siliconflow')
    return (
      <>
        <button
          type="button"
          className="wm-trigger"
          aria-haspopup="dialog"
          aria-expanded={!!anchor}
          aria-label={t('modelSwitch') + ' ' + label}
          title={label === model ? model : label + ' · ' + model}
          onClick={(e) => open(e.currentTarget)}
        >
          <ModelMark vendor={groupModels([model])[0].key} />
        </button>
        {anchor && (
          <ModelPicker
            anchor={anchor}
            onClose={() => {
              open(undefined)
              anchor.focus({ preventScroll: true })
            }}
          />
        )}
      </>
    )
  }
  const index = model === 'deepseek-v4-pro' ? 0 : 1
  const select = (next: number) => {
    if (next === index) {
      return
    }
    setModel(next === 0 ? 'deepseek-v4-pro' : 'deepseek-flash')
    if (next === 0 && useSettings.getState().search) {
      showToast(t('proNoSearchTip'))
    }
    haptic()
  }
  return (
    <Select
      className="wm-switch"
      ariaLabel={t('modelSwitch')}
      value={String(index)}
      options={[{value:'0',label:'Pro'},{value:'1',label:'Flash'}]}
      onChange={value => select(Number(value))}
    />
  )
})
