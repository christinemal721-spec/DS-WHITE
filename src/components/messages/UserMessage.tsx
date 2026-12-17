import { useTranslate } from '../../i18n/index.js'
import clsx from 'clsx'
import { memo } from 'react'
import { getFileViewType, isImage } from '../../services/attachments.js'
import { IconEditOutline16, IconEllipsisOutline16, IconTrashThin16 } from '../base/icons.js'
import { Menu } from '../base/Menu.js'
import { retryUpload } from '../../services/chat/store.js'
import type { UserMessage as UserMessageType } from '../../services/chat/types.js'
import { IconButton } from '../base/IconButton.js'
import {
  BranchSwitcher,
  type MessageVersions,
  type SelectMessageVersion,
} from './BranchSwitcher.js'
import { MessageFile } from './MessageFile.js'
import { CopyButton } from './CopyButton.js'
import { startRoundSelection } from './roundSelection.js'
import { startEdit } from '../chatInput/useComposerEdit.js'
import styles from './UserMessage.module.css'

export const UserMessage = memo(function UserMessage({
  sessionId,
  message,
  retryUploadId,
  isFirst,
  isLast,
  busy,
  versions,
  onSelectVersion,
}: {
  sessionId: string
  message: UserMessageType
  /** 回答因补传附件失败可重试时为该回答 id */
  retryUploadId: string | null
  isFirst: boolean
  isLast: boolean
  busy: boolean
  versions: MessageVersions
  onSelectVersion: SelectMessageVersion
}) {
  const t = useTranslate()
  return (
    <div className={clsx(styles.container, isFirst && styles.isFirst)}>
      {message.files.length > 0 ? (
        <div
          className={clsx(
            styles.files,
            message.files.some((file) => !isImage(getFileViewType(file.name))) &&
              styles.filesWithDocuments
          )}
        >
          {message.files.map((file) => (
            <MessageFile
              key={file.id}
              file={file}
              onRetry={retryUploadId ? () => retryUpload(sessionId, retryUploadId) : null}
            />
          ))}
        </div>
      ) : null}
      <>
          {message.content ? <div className={styles.bubble}>{message.content}</div> : null}
          <div className={styles.bottom}>
            <div className={clsx(styles.actions, isLast && styles.alwaysShow)}>
              {message.content ? <CopyButton text={message.content} /> : null}
              <IconButton
                icon={<IconEditOutline16 />}
                tooltip={t('editMessage')}
                tooltipPlacement="bottom"
                disabled={busy}
                onClick={() => startEdit(sessionId, message)}
              />
              {/* 删除收进「更多」菜单，和编辑按钮隔开，免得误触 */}
              <Menu
                options={[
                  {
                    key: 'select',
                    label: t('deleteRoundsStart'),
                    icon: <IconTrashThin16 />,
                    danger: true,
                    onSelect: () => startRoundSelection(sessionId, message.id),
                  },
                ]}
              >
                {({ toggle }) => (
                  <IconButton
                    icon={<IconEllipsisOutline16 />}
                    tooltip={t('more')}
                    tooltipPlacement="bottom"
                    disabled={busy}
                    onClick={toggle}
                  />
                )}
              </Menu>
            </div>
            <BranchSwitcher versions={versions} disabled={busy} onSelect={onSelectVersion} />
          </div>
      </>
    </div>
  )
})
