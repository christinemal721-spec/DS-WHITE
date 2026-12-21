import { manualModel } from '../../services/settings.js'
import { useComposerEdit } from './useComposerEdit.js'
import { IconCloseOutline16 } from '../base/icons.js'
import { useSmoothHeight } from '../../utils/smoothHeight.js'
import clsx from 'clsx'
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  IconGlobeLanguageOutline14,
  IconPaperclipOutline16,
  IconSendOutline16,
  IconStopFill16,
  IconThinkOutline14,
} from '../base/icons.js'
import { resolveApiProtocol, setSearch, setThinking, useSettings } from '../../services/settings.js'
import { arkAlwaysThinks } from '../../services/api/arkThinking.js'
import { supportsVision } from '../../services/modelCapabilities.js'
import { useIsMobile } from '../../app/viewport.js'
import { sendMessage, stopReply, useChatStore } from '../../services/chat/store.js'
import {
  addDraftFiles,
  EMPTY_DRAFT,
  getDraft,
  prepareDraftMessage,
  removeDraftAttachment,
  retryDraftAttachment,
  setDraftText,
  useDrafts,
} from '../../services/chat/drafts.js'
import { stopReadAloud } from '../../services/speech/readAloud.js'
import { IconButton } from '../base/IconButton.js'
import { ModelControl } from './ModelControl.js'
import { rememberModel } from '../settings/modelLibrary.js'
import { Tooltip } from '../base/Tooltip.js'
import { ensureApiKey, openSettings } from '../settings/settingsDialogState.js'
import { DragMask, useFileDrop } from './DragMask.js'
import { showToast } from '../base/toastState.js'
import { ACCEPT, isImage, resolveMimeType, useUploads } from '../../services/attachments.js'
import { DraftAttachments } from './DraftAttachments.js'
import { useVoiceInput } from './useVoiceInput.js'
import { VoiceButton } from './VoiceButton.js'
import { Spectrum } from './Spectrum.js'
import { useTranslate } from '../../i18n/index.js'
import styles from './ChatInput.module.css'
import { haptic } from '../../utils/haptic.js'
import { notifyComposerEngaged } from '../../utils/composerFocus.js'
import { playSendSound } from '../../utils/sound.js'

/** 输入框：自适应高度的文本框 + 文件 + 深度思考与智能搜索开关 + 语音输入 + 发送 / 停止 */
export const ChatInput = memo(function ChatInput({ sessionId }: { sessionId: string | null }) {
  // 切换目标时释放录音、转写和 DOM 状态；文字与附件由草稿服务保留。
  return <Input key={sessionId === null ? 'new' : `session:${sessionId}`} sessionId={sessionId} />
})

const Input = ({ sessionId }: { sessionId: string | null }) => {
  const t = useTranslate()
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const { edit, finish, removeOriginal } = useComposerEdit(sessionId, textareaRef)
  const draftKey = edit?.draftKey ?? sessionId
  const draft = useDrafts((state) => state.drafts.get(draftKey) ?? EMPTY_DRAFT)
  const { text, attachments } = draft
  const setText = (value: string) => setDraftText(draftKey, value)
  const draftReady = useUploads((state) => prepareDraftMessage(draft, state.tasks, edit?.files.length) !== null)
  const streaming = useChatStore(
    (state) => sessionId !== null && Object.hasOwn(state.streaming, sessionId)
  )
  const thinking = useSettings((state) => state.thinking)
  const importingHistory = useChatStore((state) => state.importingHistory)
  const isMobile = useIsMobile()
  const search = useSettings((state) => state.search)
  const model = useSettings((state) => state.model)
  const apiSource = useSettings((state) => state.apiSource)
  const openAi = useSettings((state) => resolveApiProtocol(state) === 'openai')
  const arkFixedThinking = apiSource === 'ark' && arkAlwaysThinks(model)
  const canThink = !openAi || apiSource === 'siliconflow' || (apiSource === 'ark' && !arkFixedThinking)
  const thinkingActive = arkFixedThinking || (canThink && thinking)
  const thinkingTooltip = arkFixedThinking
    ? t('arkAlwaysThinkingTooltip')
    : canThink ? t('deactivatedThinkTooltip') : t('openAiNoThinkTooltip')
  // 只有 DeepSeek 官方的 Pro 模型有这些限制；其他模型按各自能力处理
  const proModel = !openAi && model === 'deepseek-v4-pro'
  // 纯文本模型（如 DeepSeek-V3.2）不发送图片；DeepSeek 官方仍按 Pro 特殊处理
  const imagesSupported = openAi ? supportsVision(model) : !proModel
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [uploading, showUpload] = useState(false)
  useEffect(() => {
    const file = fileInputRef.current
    const reset = () => showUpload(false)
    file?.addEventListener('cancel', reset)
    window.addEventListener('focus', reset)
    return () => {
      file?.removeEventListener('cancel', reset)
      window.removeEventListener('focus', reset)
    }
  }, [])
  const textareaWrapperRef = useRef<HTMLDivElement>(null)
  const mirrorRef = useRef<HTMLDivElement>(null)
  // 打字换行、发送清空时输入框高度平滑变化
  useSmoothHeight(textareaWrapperRef, mirrorRef, isMobile ? 0 : 140)
  const togglesRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const toggles = togglesRef.current
    if (!toggles) {
      return
    }

    const updateLabels = () => {
      toggles.classList.remove(styles.collapsedToggles)
      toggles.classList.toggle(styles.collapsedToggles, toggles.scrollWidth > toggles.clientWidth)
    }

    updateLabels()
    const observer = new ResizeObserver(updateLabels)
    observer.observe(toggles)
    return () => observer.disconnect()
  }, [t, apiSource, model])

  const acceptFiles = (files: File[]) => {
    if (files.length === 0 || useChatStore.getState().importingHistory || !ensureApiKey()) {
      return
    }
    let accepted = files
    if (!imagesSupported) {
      const images = accepted.filter((file) => isImage(resolveMimeType(file)))
      if (images.length > 0) {
        showToast(t(proModel ? 'proNoImage' : 'modelNoImage'))
        accepted = accepted.filter((file) => !isImage(resolveMimeType(file)))
      }
    }
    if (accepted.length === 0) {
      return
    }
    const error = addDraftFiles(draftKey, accepted, useSettings.getState().apiKey ?? '', edit?.files.length)
    if (error) {
      showToast(error)
    }
  }
  const retryFile = useCallback(
    (id: string) => {
      if (!useChatStore.getState().importingHistory && ensureApiKey()) {
        retryDraftAttachment(draftKey, id, useSettings.getState().apiKey ?? '')
      }
    },
    [draftKey]
  )
  const removeFile = useCallback(
    (id: string) => {
      if (!useChatStore.getState().importingHistory) {
        removeDraftAttachment(draftKey, id)
      }
    },
    [draftKey]
  )
  const dragging = useFileDrop(acceptFiles)

  /** 转写结果插入到光标处，并把光标移到插入内容之后 */
  const voice = useVoiceInput((transcript) => {
    const textarea = textareaRef.current
    const current = getDraft(draftKey).text
    const start = textarea?.selectionStart ?? current.length
    const end = textarea?.selectionEnd ?? current.length
    setText(current.slice(0, start) + transcript + current.slice(end))
    requestAnimationFrame(() => {
      textarea?.focus({ preventScroll: true })
      textarea?.setSelectionRange(start + transcript.length, start + transcript.length)
    })
  })

  // 欢迎页导入后会话 ID 不变，不能依赖卸载取消语音；订阅开始事件也覆盖快速完成的导入。
  const cancelVoice = voice.cancel
  useEffect(
    () =>
      useChatStore.subscribe((state, previous) => {
        if (state.importingHistory && !previous.importingHistory) {
          cancelVoice()
        }
      }),
    [cancelVoice]
  )

  // 移动端录音时用频谱替代输入框内容
  const recording = voice.status === 'recording'

  // 排队、上传中或上传失败的附件都留在输入框，全部上传成功后才能发送
  const canSend = !importingHistory && !streaming && voice.status === 'idle' && draftReady

  const send = () => {
    if (
      useChatStore.getState().importingHistory ||
      voice.status !== 'idle' ||
      !prepareDraftMessage(getDraft(draftKey), useUploads.getState().tasks, edit?.files.length)
    ) {
      return
    }
    if (!imagesSupported && (edit?.files.some(file => file.isImage) || getDraft(draftKey).attachments.some((item) => item.isImage))) {
      showToast(t(proModel ? 'proNoImageTip' : 'modelNoImageTip'))
      return
    }
    if (manualModel(useSettings.getState().apiSource) && !useSettings.getState().model.trim()) {
      showToast(t('settingsArkModelRequired'))
      openSettings('data')
      return
    }
    // 文本与上传完成态由提交动作读取最新快照，不使用上一次渲染的草稿。
    if (!ensureApiKey() || !sendMessage(sessionId, edit)) {
      return
    }
    if (edit) finish()
    haptic()
    if (apiSource !== 'deepseek') {
      rememberModel(model)
    }
    playSendSound()
    stopReadAloud()
    if (isMobile) {
      textareaRef.current?.blur()
    } else {
      textareaRef.current?.focus({ preventScroll: true })
    }
  }

  return (
    <div
      className={clsx(styles.wrapper, sessionId === null ? styles.home : styles.session)}
      data-white-composer=""
      onPointerDown={notifyComposerEngaged}
      onFocusCapture={notifyComposerEngaged}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          textareaRef.current?.focus({ preventScroll: true })
        }
      }}
    >
      {edit && (
        <div className="ocean-edit" role="status">
          <span>{t('editMessage')}</span>
          <button type="button" aria-label={t('cancel')} onClick={() => { cancelVoice(); finish() }}>
            <IconCloseOutline16 />
          </button>
        </div>
      )}
      <DraftAttachments
        items={edit ? [...edit.files.map(file => ({id:file.id, retained:true as const, file})), ...attachments] : attachments}
        onRetry={retryFile}
        onRemove={id => {
          if (edit?.files.some(file => file.id === id)) removeOriginal(id)
          else removeFile(id)
        }}
      />
      <div ref={textareaWrapperRef} className={styles.textareaWrapper}>
        <textarea
          ref={textareaRef}
          className={clsx(styles.textarea, recording && isMobile && styles.textareaHidden)}
          placeholder={t('chatInputPlaceholderChat')}
          rows={2}
          // 移动端不自动聚焦，避免一打开就弹出键盘
          autoFocus={!isMobile}
          disabled={importingHistory}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onMouseDown={(event) => {
            // 首次点击时手动聚焦，避免 Safari 把整个页面滚到输入框位置。
            if (isMobile && event.button === 0 && document.activeElement !== event.currentTarget) {
              event.preventDefault()
              event.currentTarget.focus({ preventScroll: true })
            }
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) {
              return
            }
            if (edit && event.key === 'Escape') {
              event.preventDefault()
              cancelVoice()
              finish()
              return
            }
            if (event.key !== 'Enter') {
              return
            }
            // 移动端没有 Shift：Enter 换行，发送交给右侧按钮；桌面 Enter 发送、Shift+Enter 换行。
            if (isMobile || event.shiftKey) {
              return
            }
            event.preventDefault()
            send()
          }}
          onPaste={(event) => {
            const files = Array.from(event.clipboardData.files)
            if (files.length > 0) {
              event.preventDefault()
              acceptFiles(files)
            }
          }}
        />
        {recording && isMobile ? <Spectrum getAnalyser={voice.getAnalyser} /> : null}
        <div ref={mirrorRef} className={styles.mirror} aria-hidden>
          {`${text}\n`}
        </div>
      </div>
      <div className={styles.functionRow}>
        {/* 模型切换 / 深度思考 / 智能搜索开关，tooltip 在按钮上方 */}
        <div ref={togglesRef} className={styles.toggles}>
          <ModelControl />
          <Tooltip content={thinkingTooltip}>
            <button
              type="button"
              className={clsx(styles.toggle, thinkingActive && styles.selected)}
              data-thinking-toggle
              aria-label={t('thinkingSwitch')}
              aria-pressed={thinkingActive}
              disabled={!canThink}
              onClick={() => setThinking(!thinking)}
            >
              <IconThinkOutline14 />
              <span className={styles.toggleLabel}>{t('thinkingSwitch')}</span>
            </button>
          </Tooltip>
          {openAi ? null : (
            <Tooltip content={proModel ? t('proNoSearchTooltip') : t('deactivatedSearchTooltip')}>
              <button
                type="button"
                className={clsx(styles.toggle, search && !proModel && styles.selected)}
                aria-label={t('search')}
                aria-pressed={search && !proModel}
                disabled={proModel}
                onClick={() => setSearch(!search)}
              >
                <IconGlobeLanguageOutline14 />
                <span className={styles.toggleLabel}>{t('search')}</span>
              </button>
            </Tooltip>
          )}
        </div>
        <div className={styles.right}>
          {openAi ? null : (
            <VoiceButton
              status={voice.status}
              disabled={!voice.available}
              seconds={voice.seconds}
              onClick={() => {
                if (
                  voice.status !== 'idle' ||
                  (!useChatStore.getState().importingHistory && ensureApiKey())
                ) {
                  void voice.toggle()
                }
              }}
            />
          )}
          <IconButton
            size="m"
            tone="primary"
            className="wm-upload"
            data-open={uploading}
            icon={<IconPaperclipOutline16 />}
            tooltip={t('uploadFile')}
            disabled={importingHistory}
            onClick={() => {
              if (ensureApiKey()) {
                showUpload(true)
                fileInputRef.current?.click()
              }
            }}
          />
          <input
            ref={fileInputRef}
            type="file"
            multiple
            hidden
            accept={ACCEPT}
            onChange={(event) => {
              showUpload(false)
              acceptFiles(Array.from(event.target.files ?? []))
              event.target.value = ''
            }}
          />
          {streaming && sessionId ? (
            <button
              type="button"
              className={styles.sendButton}
              data-send-control
              aria-label={t('chatInputStopButtonTooltip')}
              onClick={() => {
                stopReadAloud()
                stopReply(sessionId)
              }}
            >
              <IconStopFill16 />
            </button>
          ) : (
            <button
              type="button"
              className={clsx(styles.sendButton, !canSend && styles.disabled)}
              data-send-control
              data-sound="own"
              aria-label={t('send')}
              aria-disabled={!canSend}
              onClick={send}
            >
              <IconSendOutline16 />
            </button>
          )}
        </div>
      </div>
      {dragging ? <DragMask /> : null}
    </div>
  )
}
