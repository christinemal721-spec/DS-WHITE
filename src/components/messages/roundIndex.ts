import type { Message } from '../../services/chat/types.js'

type Round = {
  user: Extract<Message, { role: 'user' }>
  reply?: Extract<Message, { role: 'assistant' }>
}
export function roundIndex(messages: Message[]) {
  const rounds: Round[] = []
  const index = new Map<string, number>()
  for (const m of messages) {
    if (m.role === 'user') rounds.push({ user: m })
    else if (rounds.length) rounds[rounds.length - 1].reply = m
    if (rounds.length) index.set(m.id, rounds.length - 1)
  }
  return { rounds, index }
}

const excerpt = (s: string) => s.slice(0, 240).replace(/\s+/g, ' ').trim()
export function previewText({ user, reply }: Round, en: boolean) {
  let ai = ''
  for (const block of reply?.blocks ?? []) {
    if (block.type === 'text' && !block.isTemplate) ai += block.text.slice(0, 240)
    if (ai.length >= 240) break
  }
  return {
    user: excerpt(user.content) || (en ? 'Attachment' : '附件'),
    ai:
      excerpt(ai) ||
      (reply?.status === 'streaming' || reply?.status === 'pending'
        ? en
          ? 'Replying…'
          : '正在回复…'
        : en
          ? 'No text reply'
          : '暂无文字回复'),
  }
}

// Use the round's original question timestamp, rendered in the device's time zone.
export function previewTime({ user }: Round, en: boolean): string | undefined {
  const date = new Date(user.createdAt)
  if (!Number.isFinite(user.createdAt) || !Number.isFinite(date.getTime())) return undefined
  return (en ? roundTimeEn : roundTimeZh).format(date)
}

const timeOptions: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
}
const roundTimeEn = new Intl.DateTimeFormat('en-US', timeOptions)
const roundTimeZh = new Intl.DateTimeFormat('zh-CN', timeOptions)
