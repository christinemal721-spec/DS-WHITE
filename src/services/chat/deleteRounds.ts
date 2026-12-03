import { getVisibleMessages, normalizeSession } from './branches.js'
import { buildSummary } from './context.js'
import { getContextRounds } from './reply.js'
import type { Message, Session } from './types.js'

export type DeleteResult = {
  session: Session
  /** 被移除的全部消息 id（含回答的各个版本及其分支） */
  removedIds: Set<string>
  /** 被移除消息引用过的附件 id，保存后检查是否还有别处引用 */
  fileIds: Set<string>
}

/**
 * 删除范围。三个选项按「删到哪儿」排开，边界都落在当前这一轮上：
 * - reply：只删这一条回答，它下面的对话一起走，其它回答版本还在。
 * - round：删本轮（提问 + 全部回答版本 + 编辑出来的提问版本），后面的对话不动。
 * - roundAndAfter：删本轮及之后，连编辑出来的提问版本一起，后面全部不留。
 */
export type DeleteScope =
  | { kind: 'reply'; replyId: string }
  | { kind: 'round'; userIds: readonly string[] }
  | { kind: 'roundAndAfter'; userId: string }

/** 弹层里每个选项要报给用户的数字 */
export type DeleteCounts = { total: number; questions: number; replies: number }

const childrenOf = (messages: readonly Message[], id: string) =>
  messages.filter((message) => message.parentId === id)

/** 以 rootIds 为根的全部子孙（含自身） */
const collectSubtree = (messages: readonly Message[], rootIds: readonly string[]): Set<string> => {
  const byParent = new Map<string | null, string[]>()
  for (const message of messages) {
    const key = message.parentId ?? null
    const ids = byParent.get(key)
    if (ids) {
      ids.push(message.id)
    } else {
      byParent.set(key, [message.id])
    }
  }
  const removed = new Set<string>()
  const stack = [...rootIds]
  while (stack.length) {
    const id = stack.pop()
    if (id === undefined || removed.has(id)) {
      continue
    }
    removed.add(id)
    stack.push(...(byParent.get(id) ?? []))
  }
  return removed
}

type RemovalOptions = {
  /** 换父节点：删本轮时把后续对话接回上一轮 */
  reattach?: ReadonlyMap<string, string | null>
  /** 删完要保留的选中关系：父节点 id → 子节点 id（必须还活着） */
  select?: ReadonlyMap<string, string>
  /** 根被删时明确指定新的根；null 表示删空了 */
  root?: string | null
}

/**
 * 移走一批消息，并把树补好：
 * - reattach 里的消息换一个父节点（删本轮时把后续对话接回上一轮）；
 * - 谁选中的子节点被删了，就退回到它最后一个还活着的子节点（也就是最后一个版本）；
 * - select 点名的父子关系最后覆盖一次，保证接上来的就是原来那一段对话；
 * - 根被删了换一个（或按 root 指定），不会留下多个根。
 */
const applyRemoval = (
  original: Session,
  remove: ReadonlySet<string>,
  { reattach, select, root }: RemovalOptions = {}
): Session => {
  const base = normalizeSession(original)
  const kept = base.messages
    .filter((message) => !remove.has(message.id))
    .map((message) => {
      if (!reattach?.has(message.id)) {
        return message
      }
      return { ...message, parentId: reattach.get(message.id) ?? null }
    })
  const keptIds = new Set(kept.map((message) => message.id))
  // 创建顺序里最后一个子节点，和原来的「退回最后一个版本」一致
  const lastChild = new Map<string, string>()
  for (const message of kept) {
    if (message.parentId) {
      lastChild.set(message.parentId, message.id)
    }
  }
  const repaired = kept.map((message) => {
    const child = message.selectedChildId
    if (child === undefined || keptIds.has(child)) {
      return message
    }
    const replacement = lastChild.get(message.id)
    return replacement === undefined
      ? { ...message, selectedChildId: undefined }
      : { ...message, selectedChildId: replacement }
  })
  const messages = select
    ? repaired.map((message) => {
        const forced = select.get(message.id)
        return forced !== undefined && keptIds.has(forced) && message.selectedChildId !== forced
          ? { ...message, selectedChildId: forced }
          : message
      })
    : repaired
  let rootMessageId = root !== undefined ? root : (base.rootMessageId ?? null)
  if (rootMessageId !== null && !keptIds.has(rootMessageId)) {
    rootMessageId = messages.find((message) => (message.parentId ?? null) === null)?.id ?? null
  }
  return { ...base, rootMessageId, messages }
}

/** 上下文管理跟着删除同步：排除列表、显式压缩轮数、滚动摘要块、自动压缩摘要 */
const syncContext = (
  original: Session,
  session: Session,
  removedIds: ReadonlySet<string>
): Session => {
  if (!removedIds.size) {
    return session
  }
  const before = getContextRounds(getVisibleMessages(original))
  const removedUsers = new Set(removedIds)
  const compress = session.contextCompress ?? 0
  const compressRemoved = before
    .slice(0, compress)
    .filter(([user]) => removedUsers.has(user.id)).length
  const after = getContextRounds(getVisibleMessages(session))
  const byUser = new Map(after.map((round) => [round[0].id, round]))
  const summaryBlocks = session.summaryBlocks
    ?.map((block) => {
      if (!block.msgIds.some((id) => removedUsers.has(id))) {
        return block
      }
      const msgIds = block.msgIds.filter((id) => !removedUsers.has(id))
      const rounds = msgIds.flatMap((id) => {
        const round = byUser.get(id)
        return round ? [round] : []
      })
      const text = buildSummary(rounds)
      return text ? { ...block, msgIds, text } : null
    })
    .filter((block) => block !== null)
  const compactionHit = session.compaction?.msgIds.some((id) => removedUsers.has(id))
  return {
    ...session,
    contextExcluded: session.contextExcluded?.filter((id) => !removedUsers.has(id)),
    ...(compress ? { contextCompress: Math.max(0, compress - compressRemoved) } : {}),
    ...(summaryBlocks ? { summaryBlocks } : {}),
    // 被压缩的轮次里有删掉的内容时，旧摘要作废；下次超出上限时按剩余对话重新整理
    ...(compactionHit ? { compaction: undefined } : {}),
  }
}

const finishDelete = (
  original: Session,
  session: Session,
  removedIds: ReadonlySet<string>
): DeleteResult => {
  const fileIds = new Set<string>()
  for (const message of original.messages) {
    if (removedIds.has(message.id) && message.role === 'user') {
      message.files.forEach((file) => fileIds.add(file.id))
    }
  }
  return {
    session: syncContext(original, session, removedIds),
    removedIds: new Set(removedIds),
    fileIds,
  }
}

/**
 * 按轮删除：本轮（这一位置的提问 + 编辑出来的其它提问版本）和它们的全部回答一起删；
 * 当前选中回答之后的对话接回这一轮的父节点，不丢失、也不和别的版本挤在一起。
 */
export const deleteRoundsFromSession = (
  original: Session,
  userIds: readonly string[]
): DeleteResult => {
  let session = normalizeSession(original)
  const removedIds = new Set<string>()
  for (const userId of userIds) {
    const user = session.messages.find((message) => message.id === userId)
    if (!user || user.role !== 'user') {
      continue
    }
    const parentId = user.parentId ?? null
    // 同一位置的全部提问版本都算本轮：留着它们会变成删除后那条消息的「版本」，也就是整段叠在一起
    const variants = session.messages.filter(
      (message) => message.role === 'user' && (message.parentId ?? null) === parentId
    )
    const replies = childrenOf(session.messages, user.id)
    const selectedReply =
      replies.find((reply) => reply.id === user.selectedChildId) ?? replies.at(-1)
    const heirs = selectedReply ? childrenOf(session.messages, selectedReply.id) : []
    // 当前这条回答后面的对话整段留下（连同它们自己的分支），其它版本的后续随版本一起删
    const keep = collectSubtree(
      session.messages,
      heirs.map((heir) => heir.id)
    )
    const roundIds = new Set<string>()
    for (const variant of variants) {
      roundIds.add(variant.id)
      for (const reply of childrenOf(session.messages, variant.id)) {
        for (const id of collectSubtree(session.messages, [reply.id])) {
          if (!keep.has(id)) {
            roundIds.add(id)
          }
        }
      }
    }
    const continuation = selectedReply?.selectedChildId
    const select =
      parentId !== null && continuation !== undefined && keep.has(continuation)
        ? new Map([[parentId, continuation]])
        : undefined
    session = applyRemoval(session, roundIds, {
      reattach: new Map(heirs.map((heir) => [heir.id, parentId] as const)),
      ...(select ? { select } : {}),
      ...(parentId === null
        ? { root: continuation !== undefined && keep.has(continuation) ? continuation : null }
        : {}),
    })
    roundIds.forEach((id) => removedIds.add(id))
  }
  return finishDelete(original, session, removedIds)
}

/** 只删一条回答：它自己连同下面的对话一起走，其它回答版本留着可以切回去 */
export const deleteReplyFromSession = (original: Session, replyId: string): DeleteResult | null => {
  const session = normalizeSession(original)
  const reply = session.messages.find((message) => message.id === replyId)
  if (!reply || reply.role !== 'assistant') {
    return null
  }
  const remove = collectSubtree(session.messages, [reply.id])
  return finishDelete(original, applyRemoval(session, remove), remove)
}

/** 删本轮及之后：同一位置的提问版本（编辑出来的兄弟）、它们的回答、以及后面的一切 */
export const deleteRoundAndAfterFromSession = (
  original: Session,
  userId: string
): DeleteResult | null => {
  const session = normalizeSession(original)
  const user = session.messages.find((message) => message.id === userId)
  if (!user || user.role !== 'user') {
    return null
  }
  const parentId = user.parentId ?? null
  const variants = session.messages.filter(
    (message) => message.role === 'user' && (message.parentId ?? null) === parentId
  )
  const remove = collectSubtree(
    session.messages,
    variants.map((message) => message.id)
  )
  return finishDelete(original, applyRemoval(session, remove), remove)
}

export const deleteByScope = (session: Session, scope: DeleteScope): DeleteResult | null => {
  switch (scope.kind) {
    case 'reply':
      return deleteReplyFromSession(session, scope.replyId)
    case 'round':
      return deleteRoundsFromSession(session, scope.userIds)
    case 'roundAndAfter':
      return deleteRoundAndAfterFromSession(session, scope.userId)
  }
}

/** 弹层里每个选项先算出「会删掉多少条」，点之前就能看见代价 */
export const previewDelete = (session: Session, scope: DeleteScope): DeleteCounts => {
  const result = deleteByScope(session, scope)
  if (!result) {
    return { total: 0, questions: 0, replies: 0 }
  }
  let questions = 0
  let replies = 0
  for (const message of session.messages) {
    if (!result.removedIds.has(message.id)) {
      continue
    }
    if (message.role === 'user') {
      questions += 1
    } else {
      replies += 1
    }
  }
  return { total: result.removedIds.size, questions, replies }
}
