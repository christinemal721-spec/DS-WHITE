import { translate, type TranslationMessage } from '../../i18n/index.js'
import { loadFile } from '../chat/db.js'
import { temperatureFields } from '../chat/temperature.js'
import { toSupportedImage } from '../imageFormat.js'
import { resolveApiBase, resolveApiProtocol, useSettings } from '../settings.js'
import { arkAlwaysThinks, arkThinkingFields } from './arkThinking.js'
import { readMessageEvent } from './parseEvent.js'
import { readServerSentEvents } from './sse.js'
import type {
  ApiErrorBody,
  CreateMessageRequest,
  FileObject,
  FilePurpose,
  MessageStreamEvent,
  MessageUsage,
  StopReason,
} from './types.js'

/** 引用 Files API 上传的图片、调用 Anthropic 兼容 Files API 时必须携带 */
const FILES_BETA = 'files-api-2025-04-14'

export type ApiErrorKind =
  /** 非 2xx 响应 */
  | 'http'
  /** 流中返回的错误帧（如等待生成超时），随后连接关闭 */
  | 'stream'
  /** 请求没有到达服务端（断网、跨域被拦截等） */
  | 'network'
  /** 流在 message_stop 之前结束 */
  | 'interrupted'
  /** 响应不符合协议（如非 SSE 响应） */
  | 'protocol'

export class ApiError extends Error {
  readonly localMessage?: TranslationMessage

  constructor(
    readonly kind: ApiErrorKind,
    message: string | TranslationMessage,
    readonly status?: number
  ) {
    super(typeof message === 'string' ? message : translate(message.key, message.params))
    this.name = 'ApiError'
    this.localMessage = typeof message === 'string' ? undefined : message
  }
}

const isErrorBody = (value: unknown): value is ApiErrorBody =>
  typeof value === 'object' &&
  value !== null &&
  'error' in value &&
  typeof (value as ApiErrorBody).error?.message === 'string'

const readErrorResponse = async (
  response: Response,
  kind: 'http' | 'protocol' = 'http',
  fallback = response.statusText
): Promise<ApiError> => {
  const text = await response.text().catch(() => '')
  let message = text || fallback
  try {
    const body: unknown = JSON.parse(text)
    if (isErrorBody(body)) {
      message = body.error.message
    }
  } catch {
    // 非 JSON 响应体直接展示原文
  }
  return new ApiError(kind, message, response.status)
}

export const request = async (url: string, init: RequestInit): Promise<Response> => {
  let response: Response
  try {
    response = await fetch(url, init)
  } catch (error) {
    if (init.signal?.aborted) {
      throw error
    }
    throw new ApiError('network', error instanceof Error ? error.message : String(error))
  }
  if (!response.ok) {
    throw await readErrorResponse(response)
  }
  return response
}

const anthropicHeaders = (apiKey: string, beta: boolean): Record<string, string> => ({
  // DeepSeek 兼容接口的鉴权方式，也可使用 Authorization: Bearer。
  'x-api-key': apiKey,
  // Files API 和通过 file_id 引用图片时必传；纯文本聊天无需携带。
  ...(beta ? { 'anthropic-beta': FILES_BETA } : {}),
})

/** OpenRouter 的模型列表可匿名访问，改用专用的密钥校验接口 */
export const verifyApiKey = async (apiKey: string, signal?: AbortSignal): Promise<void> => {
  const path = useSettings.getState().apiSource === 'openrouter' ? 'key' : 'models'
  await request(`${resolveApiBase()}/${path}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${apiKey}` },
    signal,
  })
}

export type BalanceItem = {
  currency: string
  total_balance: string
  granted_balance: string
  topped_up_balance: string
}

export type BalanceInfo = {
  is_available: boolean
  balance_infos?: BalanceItem[]
}

/** 查询 DeepSeek 官方账户余额（不产生费用）。 */
export const fetchBalance = async (apiKey: string, signal?: AbortSignal): Promise<BalanceInfo> => {
  const response = await request(`${resolveApiBase()}/user/balance`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${apiKey}` },
    signal,
  })
  return (await response.json()) as BalanceInfo
}

/**
 * POST /anthropic/v1/files 上传附件（不设过期时间，会话里的历史附件一直可用）。
 * purpose 为 null 时不传该字段（图片）；purpose 必须排在 file 之前。
 */
export const uploadFile = async (
  apiKey: string,
  file: File,
  purpose: FilePurpose | null,
  signal?: AbortSignal
): Promise<FileObject> => {
  const form = new FormData()
  if (purpose) {
    form.append('purpose', purpose)
  }
  form.append('file', file)
  const response = await request(`${resolveApiBase()}/anthropic/v1/files`, {
    method: 'POST',
    headers: anthropicHeaders(apiKey, true),
    body: form,
    signal,
  })
  return (await response.json()) as FileObject
}

/** DELETE /anthropic/v1/files/{file_id} */
export const deleteFile = async (apiKey: string, fileId: string): Promise<void> => {
  await request(`${resolveApiBase()}/anthropic/v1/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: anthropicHeaders(apiKey, true),
  })
}

const hasFile = (body: CreateMessageRequest) =>
  body.messages.some(
    (message) =>
      typeof message.content !== 'string' &&
      message.content.some((block) => block.type === 'image' || block.type === 'document')
  )

/**
 * POST /anthropic/v1/messages（stream: true），逐个产出流式事件，收到 message_stop 时结束。
 * ping、保活注释与无法解析的内容不产出；中止请求时抛出 signal 的 AbortError。
 */
export async function* streamMessage(
  apiKey: string,
  body: CreateMessageRequest,
  signal: AbortSignal
): AsyncGenerator<MessageStreamEvent> {
  if (resolveApiProtocol() === 'openai') {
    yield* streamOpenAi(apiKey, body, signal)
    return
  }
  const { temperature, ...requestBody } = body
  const response = await request(`${resolveApiBase()}/anthropic/v1/messages`, {
    method: 'POST',
    headers: {
      ...anthropicHeaders(apiKey, hasFile(body)),
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify({
      ...requestBody,
      ...temperatureFields(temperature, body.thinking.type === 'enabled'),
      stream: true,
    }),
    signal,
  })
  const contentType = response.headers.get('Content-Type') ?? ''
  if (!response.body || !contentType.includes('text/event-stream')) {
    throw await readErrorResponse(response, 'protocol', '')
  }
  for await (const { event: eventName, data } of readServerSentEvents(response.body, signal)) {
    let payload: unknown
    try {
      payload = JSON.parse(data)
    } catch {
      if (eventName !== 'error') {
        continue
      }
    }
    if (isErrorBody(payload)) {
      throw new ApiError('stream', payload.error.message)
    }
    if (eventName === 'error') {
      throw new ApiError('stream', data)
    }
    const event = readMessageEvent(payload)
    if (!event) {
      continue
    }
    yield event
    if (event.type === 'message_stop') {
      return
    }
  }
  // 服务端没有提供错误内容时保持为空，不推测断流原因。
  throw new ApiError('interrupted', '')
}

// ---------- OpenAI 兼容的 /chat/completions 适配 ----------

type OpenAiContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }

type OpenAiMessage = {
  role: 'system' | 'user' | 'assistant'
  content: string | OpenAiContentPart[]
}

type OpenAiChunk = {
  id?: string
  model?: string
  choices?: {
    delta?: {
      content?: string | null
      reasoning_content?: string | null
      reasoning?: string | null
    }
    finish_reason?: string | null
  }[]
  usage?: {
    prompt_tokens?: number
    completion_tokens?: number
    prompt_tokens_details?: { cached_tokens?: number }
  }
}

const localFileId = (fileId: string) =>
  fileId.startsWith('local:') ? fileId.slice('local:'.length) : fileId

const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error('read file failed'))
    reader.readAsDataURL(blob)
  })

const imageDataUrl = async (fileId: string): Promise<string | null> => {
  try {
    const blob = await loadFile(localFileId(fileId))
    if (!blob) {
      return null
    }
    const ready = await toSupportedImage(blob, 'image')
    return await blobToDataUrl(ready.blob)
  } catch {
    return null
  }
}

const toOpenAiUserContent = async (
  content: Extract<CreateMessageRequest['messages'][number], { role: 'user' }>['content']
): Promise<string | OpenAiContentPart[]> => {
  if (typeof content === 'string') {
    return content
  }
  const parts: OpenAiContentPart[] = []
  for (const block of content) {
    if (block.type === 'text') {
      if (block.text) {
        parts.push({ type: 'text', text: block.text })
      }
    } else if (block.type === 'image') {
      const url = await imageDataUrl(block.source.file_id)
      parts.push(
        url
          ? { type: 'image_url', image_url: { url } }
          : { type: 'text', text: '[图片附件无法读取，未发送]' }
      )
    } else {
      parts.push({ type: 'text', text: '[文档附件未发送：当前接口不支持文档内容]' })
    }
  }
  if (parts.every((part) => part.type === 'text')) {
    return parts.map((part) => (part.type === 'text' ? part.text : '')).join('\n')
  }
  return parts
}

const toOpenAiMessages = async (body: CreateMessageRequest): Promise<OpenAiMessage[]> => {
  const messages: OpenAiMessage[] = []
  if (body.system.trim()) {
    messages.push({ role: 'system', content: body.system })
  }
  for (const message of body.messages) {
    if (message.role === 'latest_reminder') {
      continue
    }
    if (message.role === 'user') {
      messages.push({ role: 'user', content: await toOpenAiUserContent(message.content) })
      continue
    }
    const text = message.content
      .flatMap((block) => (block.type === 'text' ? [block.text] : []))
      .join('\n')
    if (text) {
      messages.push({ role: 'assistant', content: text })
    }
  }
  return messages
}

const mapUsage = (usage: OpenAiChunk['usage']): MessageUsage | undefined => {
  if (!usage) {
    return undefined
  }
  const cached = usage.prompt_tokens_details?.cached_tokens ?? 0
  const prompt = usage.prompt_tokens ?? 0
  return {
    input_tokens: Math.max(0, prompt - cached),
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: cached,
    output_tokens: usage.completion_tokens ?? 0,
  }
}

const mapFinishReason = (reason: string | null | undefined): StopReason => {
  switch (reason) {
    case 'length':
      return 'max_tokens'
    case 'tool_calls':
    case 'function_call':
      return 'tool_use'
    case 'content_filter':
      return 'refusal'
    default:
      return 'end_turn'
  }
}

/**
 * OpenAI 兼容的流式 Chat Completions：把通用请求转成 OpenAI messages，
 * 再把增量翻译回应用内部使用的 Anthropic 风格事件。
 */
async function* streamOpenAi(
  apiKey: string,
  body: CreateMessageRequest,
  signal: AbortSignal
): AsyncGenerator<MessageStreamEvent> {
  const messages = await toOpenAiMessages(body)
  const settings = useSettings.getState()
  const ark = settings.apiSource === 'ark'
  const payload: Record<string, unknown> = {
    model: body.model,
    messages,
    ...temperatureFields(body.temperature, body.thinking.type === 'enabled' || (ark && arkAlwaysThinks(body.model))),
    ...(ark ? arkThinkingFields(body.model, body.thinking) : {}),
    stream: true,
  }
  // 硅基流动用 enable_thinking 在推理 / 非推理模式之间切换
  if (settings.apiSource === 'siliconflow') {
    payload.enable_thinking = body.thinking.type === 'enabled'
  }
  const response = await request(`${resolveApiBase()}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify(payload),
    signal,
  })
  const contentType = response.headers.get('Content-Type') ?? ''
  if (!response.body || !contentType.includes('text/event-stream')) {
    throw await readErrorResponse(response, 'protocol', '')
  }

  let started = false
  let nextIndex = 0
  let currentIndex = -1
  let currentKind: 'text' | 'thinking' | null = null
  let finishReason: string | null = null
  let usage: MessageUsage | undefined

  const startMessage = (chunk: OpenAiChunk): MessageStreamEvent[] => {
    if (started) {
      return []
    }
    started = true
    return [
      {
        type: 'message_start',
        message: {
          id: chunk.id ?? '',
          model: chunk.model ?? body.model,
          usage: mapUsage(chunk.usage),
        },
      },
    ]
  }

  const openBlock = (kind: 'text' | 'thinking'): MessageStreamEvent[] => {
    const events: MessageStreamEvent[] = []
    if (currentKind) {
      events.push({ type: 'content_block_stop', index: currentIndex })
    }
    const index = nextIndex++
    events.push({
      type: 'content_block_start',
      index,
      content_block:
        kind === 'text'
          ? { type: 'text', text: '' }
          : { type: 'thinking', thinking: '', signature: '' },
    })
    currentKind = kind
    currentIndex = index
    return events
  }

  for await (const { data } of readServerSentEvents(response.body, signal)) {
    if (data.trim() === '[DONE]') {
      break
    }
    let payload: unknown
    try {
      payload = JSON.parse(data)
    } catch {
      continue
    }
    if (isErrorBody(payload)) {
      throw new ApiError('stream', payload.error.message)
    }
    const chunk = payload as OpenAiChunk
    for (const event of startMessage(chunk)) {
      yield event
    }
    if (chunk.usage) {
      usage = mapUsage(chunk.usage)
    }
    const choice = chunk.choices?.[0]
    if (!choice) {
      continue
    }
    if (choice.finish_reason) {
      finishReason = choice.finish_reason
    }
    const delta = choice.delta
    if (!delta) {
      continue
    }
    const reasoning =
      typeof delta.reasoning_content === 'string'
        ? delta.reasoning_content
        : typeof delta.reasoning === 'string'
          ? delta.reasoning
          : ''
    if (reasoning) {
      if (currentKind !== 'thinking') {
        for (const event of openBlock('thinking')) {
          yield event
        }
      }
      yield {
        type: 'content_block_delta',
        index: currentIndex,
        delta: { type: 'thinking_delta', thinking: reasoning },
      }
    }
    if (typeof delta.content === 'string' && delta.content) {
      if (currentKind !== 'text') {
        for (const event of openBlock('text')) {
          yield event
        }
      }
      yield {
        type: 'content_block_delta',
        index: currentIndex,
        delta: { type: 'text_delta', text: delta.content },
      }
    }
  }

  if (!started) {
    yield { type: 'message_start', message: { id: '', model: body.model } }
  }
  if (currentKind) {
    yield { type: 'content_block_stop', index: currentIndex }
  }
  yield {
    type: 'message_delta',
    delta: {
      stop_reason: mapFinishReason(finishReason),
      stop_sequence: null,
    },
    usage,
  }
  yield { type: 'message_stop' }
}
