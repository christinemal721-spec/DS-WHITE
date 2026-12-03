import { useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { previewDelete, type DeleteScope } from '../../services/chat/deleteRounds.js'
import { deleteMessages, stopReply, useChatStore } from '../../services/chat/store.js'
import { haptic } from '../../utils/haptic.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import styles from './DeleteDialog.module.css'

/** 删除入口：从某一条回答，或者从多选里的若干轮进来 */
export type DeleteTarget =
  | { kind: 'reply'; replyId: string }
  | { kind: 'rounds'; userIds: readonly string[] }

type Row = {
  key: string
  title: string
  hint: string
  total: number
  /** 不适用的原因：这一行灰掉但留着，免得用户以为是页面没更新 */
  reason?: string
  scope?: DeleteScope
}

/**
 * 删除范围选择：四个范围按「删到哪儿」排开，每行都先算好会删掉多少条消息，
 * 点之前就能看见代价。删除本身在 services/chat/deleteRounds.ts。
 */
export const DeleteDialog = ({
  sessionId,
  target,
  onClose,
}: {
  sessionId: string
  target: DeleteTarget
  onClose: (deleted: boolean) => void
}) => {
  const t = useTranslate()
  const session = useChatStore((state) => state.sessionCache[sessionId])
  // 有回答在生成时不能删：先在弹层里告诉用户，并给一个停止按钮，而不是点完弹一句听不懂的提示
  const streaming = useChatStore((state) => Boolean(state.streaming[sessionId]))
  const [busy, setBusy] = useState(false)
  if (!session) {
    return null
  }
  const byId = new Map(session.messages.map((message) => [message.id, message]))
  const reply = target.kind === 'reply' ? byId.get(target.replyId) : undefined
  // 单轮上下文：回答入口取它自己那一轮；多选入口只在选了一轮时才谈得上「这一条 / 这一轮之前」
  const anchorUserId =
    target.kind === 'reply'
      ? (reply?.parentId ?? undefined)
      : target.userIds.length === 1
        ? target.userIds[0]
        : undefined
  const anchorUser = anchorUserId ? byId.get(anchorUserId) : undefined
  const anchorReply =
    reply ??
    (anchorUser
      ? (session.messages.find(
          (message) => message.parentId === anchorUser.id && message.id === anchorUser.selectedChildId
        ) ??
        session.messages
          .filter((message) => message.parentId === anchorUser.id && message.role === 'assistant')
          .at(-1))
      : undefined)
  const roundUserIds = target.kind === 'rounds' ? target.userIds : anchorUser ? [anchorUser.id] : []

  const count = (scope: DeleteScope | undefined) =>
    scope ? previewDelete(session, scope).total : 0
  const rows: Row[] = []

  {
    const scope: DeleteScope | undefined =
      anchorReply?.role === 'assistant' ? { kind: 'reply', replyId: anchorReply.id } : undefined
    const total = count(scope)
    rows.push({
      key: 'reply',
      title: t('deleteScopeReply'),
      hint: t('deleteScopeReplyHint'),
      total,
      scope: total > 0 ? scope : undefined,
      reason: !scope ? t('deleteWhyNoReply') : total === 0 ? t('deleteWhyOnlyAnswer') : undefined,
    })
  }
  {
    const scope: DeleteScope | undefined = roundUserIds.length
      ? { kind: 'round', userIds: roundUserIds }
      : undefined
    const total = count(scope)
    rows.push({
      key: 'round',
      title: t('deleteScopeRound'),
      hint: t('deleteScopeRoundHint'),
      total,
      scope,
      reason: total > 0 ? undefined : t('deleteWhyNothing'),
    })
  }
  {
    const scope: DeleteScope | undefined = anchorUser
      ? { kind: 'roundAndAfter', userId: anchorUser.id }
      : undefined
    rows.push({
      key: 'roundAndAfter',
      title: t('deleteScopeRoundAndAfter'),
      hint: t('deleteScopeRoundAndAfterHint'),
      total: count(scope),
      scope,
      reason: scope ? undefined : t('deleteWhySingle'),
    })
  }
  const run = (row: Row) => {
    if (busy || streaming || !row.scope) {
      return
    }
    setBusy(true)
    const outcome = deleteMessages(session.id, row.scope)
    if (outcome === 'ok') {
      haptic()
      showToast(t('deleteDoneCount', { count: row.total }))
    } else {
      showToast({
        type: 'error',
        key:
          outcome === 'empty'
            ? 'deleteFailedEmpty'
            : outcome === 'missing'
              ? 'deleteFailedMissing'
              : 'deleteFailedBusy',
      })
    }
    onClose(outcome === 'ok')
  }

  return (
    <Modal
      title={t('deleteScopeTitle')}
      onClose={() => onClose(false)}
      footer={
        <Button variant="outlined" size="m" autoFocus onClick={() => onClose(false)}>
          {t('cancel')}
        </Button>
      }
    >
      <p className={styles.intro}>{t('deleteScopeIntro')}</p>
      {streaming ? (
        <div className={styles.notice}>
          <span className={styles.noticeText}>{t('deleteStreamingNotice')}</span>
          <button
            type="button"
            className={styles.stop}
            data-ripple
            onClick={() => stopReply(session.id)}
          >
            {t('deleteStopGenerating')}
          </button>
        </div>
      ) : null}
      <div className={styles.list}>
        {rows.map((row) => (
          <button
            key={row.key}
            type="button"
            className={styles.row}
            data-ripple
            disabled={busy || streaming || !row.scope || row.reason !== undefined}
            onClick={() => run(row)}
          >
            <span className={styles.title}>{row.title}</span>
            <span className={styles.hint}>{row.hint}</span>
            {row.reason ? (
              <span className={styles.reason}>{row.reason}</span>
            ) : (
              <span className={styles.count}>{t('deleteScopeCount', { count: row.total })}</span>
            )}
          </button>
        ))}
      </div>
    </Modal>
  )
}
