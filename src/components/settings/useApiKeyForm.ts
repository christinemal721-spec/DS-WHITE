import { manualModel } from '../../services/settings.js'
import { useState } from 'react'
import { ApiError, verifyApiKey } from '../../services/api/client.js'
import { classifyApiError } from '../../services/api/errors.js'
import { useModels } from '../../services/models.js'
import { resolveApiBase, setApiKey, useSettings } from '../../services/settings.js'
import { useTranslate } from '../../i18n/index.js'

/** 输入 API Key 后先通过服务商接口校验，通过才保存 */
export const useApiKeyForm = (onSaved?: () => void) => {
  const t = useTranslate()
  const [value, setValue] = useState('')
  const [verifying, setVerifying] = useState(false)
  const [failure, setFailure] = useState<{ cause: unknown } | null>(null)
  const cause = failure?.cause
  const error =
    failure === null
      ? null
      : classifyApiError(cause) === 'unauthorized'
        ? t('apiKeyInvalid')
        : classifyApiError(cause) === 'network'
          ? t('commonNetworkErrorToast')
          : t('apiKeyVerificationFailed', {
              message:
                cause instanceof ApiError && cause.localMessage
                  ? t(cause.localMessage.key, cause.localMessage.params)
                  : cause instanceof Error
                    ? cause.message
                    : String(cause),
            })

  const submit = async () => {
    const apiKey = value.trim()
    if (!apiKey || verifying) {
      return
    }
    const { apiSource } = useSettings.getState()
    const base = resolveApiBase()
    const isCurrent = () => useSettings.getState().apiSource === apiSource && resolveApiBase() === base
    setVerifying(true)
    setFailure(null)
    try {
      // Ark's authenticated model endpoint is not browser-accessible from WHITE.
      // Saving locally is not verification; only a chat sent by the user can validate it.
      if (!manualModel(apiSource)) await verifyApiKey(apiKey)
      if (!isCurrent()) return
      setApiKey(apiKey)
      if (!manualModel(apiSource)) void useModels.getState().load(true)
      setValue('')
      onSaved?.()
    } catch (e) {
      if (isCurrent()) setFailure({ cause: e })
    } finally {
      setVerifying(false)
    }
  }

  return { value, setValue, verifying, error, submit }
}
