import { useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { getVisibleMessages } from '../../services/chat/branches.js'
import { useChatStore } from '../../services/chat/store.js'
import type { Session } from '../../services/chat/types.js'
import { endRoundSelection, setRangeMode, setRounds, useRoundSelection } from './roundSelection.js'
import { DeleteDialog } from './DeleteDialog.js'
import clsx from 'clsx'
import styles from './RoundSelectBar.module.css'

/** 多选删除时替换输入框的底栏：取消 / 已选数量 / 连选 / 全选 / 删除（先选范围，再删）。 */
export const RoundSelectBar = ({ session }: { session: Session }) => {
  const t = useTranslate()
  const ids = useRoundSelection((state) => state.ids)
  const rangeMode = useRoundSelection((state) => state.rangeMode)
  const hasAnchor = useRoundSelection((state) => state.anchor !== null)
  const busy = useChatStore((state) => Boolean(state.streaming[session.id]))
  const [choosing, setChoosing] = useState(false)
  const allIds = getVisibleMessages(session)
    .filter((message) => message.role === 'user')
    .map((message) => message.id)
  const selectedIds = ids.filter((id) => allIds.includes(id))
  const count = selectedIds.length
  const allSelected = count > 0 && count === allIds.length

  return (
    <div data-motion="rise" className={styles.bar} role="toolbar" aria-label={t('deleteRoundsToolbar')}>
      <button type="button" className={styles.text} data-ripple onClick={endRoundSelection}>
        {t('cancel')}
      </button>
      <span className={styles.count} aria-live="polite">
        {rangeMode ? t('deleteRoundsRangeHint') : t('deleteRoundsSelected', { count })}
      </span>
      {/* 连选：先点一轮，再点这里，然后点另一轮 → 中间全部选上；长对话不用一轮轮点 */}
      <button
        type="button"
        className={clsx(styles.text, rangeMode && styles.textActive)}
        data-ripple
        aria-pressed={rangeMode}
        disabled={!hasAnchor || allIds.length < 2}
        onClick={() => setRangeMode(!rangeMode)}
      >
        {t('deleteRoundsRange')}
      </button>
      <button
        type="button"
        className={styles.text}
        data-ripple
        onClick={() => setRounds(allSelected ? [] : allIds)}
      >
        {allSelected ? t('deleteRoundsNone') : t('deleteRoundsAll')}
      </button>
      <button
        type="button"
        className={styles.delete}
        data-ripple
        disabled={count === 0 || busy}
        onClick={() => setChoosing(true)}
      >
        {t('delete')}
      </button>
      {choosing ? (
        <DeleteDialog
          sessionId={session.id}
          target={{ kind: 'rounds', userIds: selectedIds }}
          onClose={(deleted) => {
            setChoosing(false)
            if (deleted) {
              endRoundSelection()
            }
          }}
        />
      ) : null}
    </div>
  )
}
