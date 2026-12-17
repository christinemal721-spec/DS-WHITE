import { useStorageHealth } from '../storageHealth.js'
import { create } from 'zustand'
import type { TranslationMessage } from '../../i18n/index.js'
import { createId } from '../../utils/id.js'
import {
  cancelUpload,
  isImage,
  resolveMimeType,
  uploadAttachment,
  validateFiles,
  type UploadTask,
} from '../attachments.js'
import type { FileAttachment } from './types.js'

export type DraftAttachment = {
  /** 本地标识，也是 IndexedDB 原件与上传任务的 key */
  id: string
  file: File
  isImage: boolean
}

type Draft = { text: string; attachments: DraftAttachment[] }

export const EMPTY_DRAFT: Draft = { text: '', attachments: [] }

/** null 表示新对话的草稿。 */
export const useDrafts = create<{ drafts: Map<string | null, Draft> }>(() => ({
  drafts: new Map(),
}))

export const getDraft = (sessionId: string | null): Draft =>
  useDrafts.getState().drafts.get(sessionId) ?? EMPTY_DRAFT

const updateDraft = (sessionId: string | null, update: (draft: Draft) => Draft) =>
  useDrafts.setState((state) => {
    const draft = update(state.drafts.get(sessionId) ?? EMPTY_DRAFT)
    const drafts = new Map(state.drafts)
    if (draft.text || draft.attachments.length > 0) {
      drafts.set(sessionId, draft)
    } else {
      drafts.delete(sessionId)
    }
    return { drafts }
  })

// Only ordinary unsent text survives a restart. Never persist upload handles
// or transient edit buffers (which refer to a particular in-memory branch).
const prefix = 'chat-demo:draft:'
const draftKey = (id: string | null) => prefix + (id ?? 'new')
const pending = new Map<string | null, string>()
let timer: ReturnType<typeof setTimeout> | undefined

export const flushDrafts = () => {
  clearTimeout(timer)
  timer = undefined
  if (!pending.size) {
    return
  }
  try {
    for (const [id, text] of pending) {
      if (text) {
        localStorage.setItem(draftKey(id), text)
      } else {
        localStorage.removeItem(draftKey(id))
      }
      pending.delete(id)
    }
    useStorageHealth.setState({ draftFailed: false })
  } catch {
    useStorageHealth.setState({ draftFailed: true })
  }
}

const queueDraft = (id: string | null, text: string) => {
  if (id?.startsWith('ocean:edit:')) {
    return
  }
  pending.set(id, text)
  if (!text) {
    flushDrafts()
  } else {
    timer ??= setTimeout(flushDrafts, 300)
  }
}

const savedKeys = () => Object.keys(localStorage).filter((key) => key.startsWith(prefix))
export const restoreDrafts = (ids: string[]) => {
  const drafts = new Map(useDrafts.getState().drafts)
  const valid = new Set(ids)
  try {
    for (const key of savedKeys()) {
      const suffix = key.slice(prefix.length)
      const id = suffix === 'new' ? null : suffix
      if (id && !valid.has(id)) {
        continue
      }
      const text = localStorage.getItem(key)
      if (text && !drafts.has(id)) {
        drafts.set(id, { text, attachments: [] })
      }
    }
    useDrafts.setState({ drafts })
  } catch {
    // Reading drafts is optional. Never block access to saved conversations.
  }
}

export const setDraftText = (sessionId: string | null, text: string) => {
  updateDraft(sessionId, (draft) => ({ ...draft, text }))
  queueDraft(sessionId, text)
}

const upload = (attachment: DraftAttachment, apiKey: string) => {
  // 上传任务负责记录错误，输入框的附件卡片展示失败及重试入口。
  void uploadAttachment(
    apiKey,
    attachment.id,
    attachment.file,
    attachment.file.name,
    attachment.isImage
  ).catch(() => {})
}

/** 整批校验通过后才加入草稿并开始上传。 */
export const addDraftFiles = (
  sessionId: string | null,
  files: File[],
  apiKey: string,
  retainedCount = 0
): TranslationMessage | null => {
  if (files.length === 0) {
    return null
  }
  const error = validateFiles(files, retainedCount + getDraft(sessionId).attachments.length)
  if (error) {
    return error
  }
  const added = files.map(
    (file): DraftAttachment => ({
      id: createId(),
      file,
      isImage: isImage(resolveMimeType(file)),
    })
  )
  updateDraft(sessionId, (draft) => ({ ...draft, attachments: [...draft.attachments, ...added] }))
  added.forEach((attachment) => upload(attachment, apiKey))
  return null
}

export const retryDraftAttachment = (
  sessionId: string | null,
  attachmentId: string,
  apiKey: string
) => {
  const attachment = getDraft(sessionId).attachments.find((item) => item.id === attachmentId)
  if (attachment) {
    upload(attachment, apiKey)
  }
}

/** 发送按钮和实际提交共用规则：有内容，且全部附件已上传成功。 */
export const prepareDraftMessage = (
  draft: Draft,
  tasks: Record<string, UploadTask>,
  retainedCount = 0
) => {
  const text = draft.text.trim()
  if (!text && !retainedCount && draft.attachments.length === 0) {
    return null
  }
  const files: (FileAttachment & { serverId: string; blob: Blob })[] = []
  for (const attachment of draft.attachments) {
    const task = tasks[attachment.id]
    if (task?.status !== 'done' || !task.serverId) {
      return null
    }
    files.push({
      id: attachment.id,
      serverId: task.serverId,
      name: attachment.file.name,
      size: attachment.file.size,
      isImage: attachment.isImage,
      mimeType: resolveMimeType(attachment.file),
      blob: attachment.file,
    })
  }
  return { text, files }
}

export const removeDraftAttachment = (sessionId: string | null, attachmentId: string) => {
  const attachment = getDraft(sessionId).attachments.find((item) => item.id === attachmentId)
  if (!attachment) {
    return
  }
  cancelUpload(attachment.id)
  updateDraft(sessionId, (draft) => ({
    ...draft,
    attachments: draft.attachments.filter((item) => item.id !== attachmentId),
  }))
}

/** 发送成功后原件与 serverId 已交给会话，保留上传完成态。 */
export const clearSentDraft = (sessionId: string | null) => {
  const text = getDraft(sessionId).text
  flushDrafts()
  updateDraft(sessionId, () => EMPTY_DRAFT)
  // Keep the last durable text until IndexedDB actually commits the message.
  return () => {
    if (!text || sessionId?.startsWith('ocean:edit:') || getDraft(sessionId).text) {
      return
    }
    try {
      if (localStorage.getItem(draftKey(sessionId)) === text) {
        queueDraft(sessionId, '')
      }
    } catch {
      useStorageHealth.setState({ draftFailed: true })
    }
  }
}

/** 删除会话或替换历史成功后，释放尚未发送的草稿及上传任务。 */
export const clearDraft = (sessionId: string | null) => {
  getDraft(sessionId).attachments.forEach((attachment) => cancelUpload(attachment.id))
  updateDraft(sessionId, () => EMPTY_DRAFT)
  queueDraft(sessionId, '')
}

export const clearAllDrafts = () => {
  pending.clear()
  try {
    for (const key of savedKeys()) {
      localStorage.removeItem(key)
    }
  } catch {
    useStorageHealth.setState({ draftFailed: true })
  }
  for (const draft of useDrafts.getState().drafts.values()) {
    draft.attachments.forEach((attachment) => cancelUpload(attachment.id))
  }
  useDrafts.setState({ drafts: new Map() })
}
