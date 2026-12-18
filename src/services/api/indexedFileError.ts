import type { CreateMessageRequest } from './types.js'

const INVALID_FILE_AT_MESSAGE = /\bmessages\[(\d+)\]\.content:\s*invalid file_id\b/i

/** null 表示不是这种报错；空集合表示能识别报错，但定位不到附件。 */
export const indexedInvalidFileIds = (
  status: number | undefined,
  message: string,
  sent: CreateMessageRequest['messages']
): Set<string> | null => {
  if (status !== 400 && status !== 422) {
    return null
  }
  const position = INVALID_FILE_AT_MESSAGE.exec(message)
  if (!position) {
    return null
  }
  const entry = sent[Number(position[1])]
  const ids = new Set<string>()
  if (entry?.role === 'user' && Array.isArray(entry.content)) {
    for (const block of entry.content) {
      if ((block.type === 'image' || block.type === 'document') && block.source.type === 'file') {
        ids.add(block.source.file_id)
      }
    }
  }
  return ids
}
