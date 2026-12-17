import { memo, useState } from 'react'
import { IconChevronDownOutline14 } from '../base/icons.js'
import { setModel, useSettings } from '../../services/settings.js'
import { groupModels, modelDisplayName } from '../../services/modelGroups.js'
import { useTranslate } from '../../i18n/index.js'
import { haptic } from '../../utils/haptic.js'
import { showToast } from '../base/toastState.js'
import { ModelPicker } from '../settings/ModelPicker.js'
import { ModelMark } from '../settings/ModelMark.js'

export const ModelControl = memo(function ModelControl() {
  const t = useTranslate()
  const model = useSettings((s) => s.model)
  const source = useSettings((s) => s.apiSource)
  const [anchor, open] = useState<HTMLElement>()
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
    <label className="wm-switch" data-no-sheet-drag="">
      <span aria-hidden="true">{index === 0 ? 'Pro' : 'Flash'}</span>
      <IconChevronDownOutline14 />
      <select aria-label={t('modelSwitch')} value={index} onChange={e => select(Number(e.target.value))}>
        <option value="0">Pro</option>
        <option value="1">Flash</option>
      </select>
    </label>
  )
})
