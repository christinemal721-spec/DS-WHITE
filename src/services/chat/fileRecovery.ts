import type { MessageParam } from '../api/types.js'
import type { Message } from './types.js'

// 兼容接口的本地占位符只能用于读取原件，不能作为 Files API 的文件 ID。
// 仅处理补传后的请求快照，不改动数据库或原附件。
export function remoteSnapshot<T extends Message>(message: T): T {
  if (message.role !== 'user' || !message.files.some((f) => f.serverId?.startsWith('local:'))) {
    return message
  }
  return {
    ...message,
    files: message.files.map((f) =>
      f.serverId?.startsWith('local:') ? { ...f, serverId: null } : f
    ),
  }
}

export const invalidFilePattern =
  /(?:\.source\.file_id|messages(?:\[\d+\]|\.\d+)\.content(?:\[\d+\]|\.\d+)?):\s*invalid file_id\b/i

// 以最终发送的数组为准，避免误清压缩、排除或未发送的历史附件。
export function rejectedFiles(sent: MessageParam[], reason: string): Set<string> {
  const pos = /messages(?:\[(\d+)\]|\.(\d+))\.content(?:\[(\d+)\]|\.(\d+))?/i.exec(reason)
  const named = new Set(reason.match(/file-api-[\w-]+/g) ?? [])
  const ids = new Set<string>()
  sent.forEach((message, i) => {
    if (pos && i !== Number(pos[1] ?? pos[2])) {
      return
    }
    if (message.role !== 'user' || !Array.isArray(message.content)) {
      return
    }
    const index = pos?.[3] ?? pos?.[4]
    message.content.forEach((block, j) => {
      if (index !== undefined && Number(index) !== j) {
        return
      }
      if (block.type !== 'image' && block.type !== 'document') {
        return
      }
      const id = block.source.file_id
      if (!id.startsWith('local:') && (!named.size || named.has(id))) {
        ids.add(id)
      }
    })
  })
  // 部分端点的错误下标不计入 latest_reminder，先按原位置匹配再尝试去掉提醒。
  if (pos && !ids.size && sent.some((m) => m.role === 'latest_reminder')) {
    return rejectedFiles(
      sent.filter((m) => m.role !== 'latest_reminder'),
      reason
    )
  }
  return ids
}
