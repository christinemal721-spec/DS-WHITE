import clsx from 'clsx'
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { useChatStore } from '../../services/chat/store.js'
import { haptic } from '../../utils/haptic.js'
import { Button } from './Button.js'
import { IconEditOutline16, IconDarkOutline16, IconSearchOutline16, IconDataOutline16 } from './icons.js'
import { acknowledged, useSplashDone } from './IntroNotice.js'
import { NOTICE_KEY, NOTICE_VERSION, markNoticeSeen, noticeSeen } from './updateNoticeState.js'
import { Modal } from './Modal.js'
import styles from './IntroNotice.module.css'

/** 「【…】」里的字加粗，括号去掉（公告里括号会和「」叠在一起） */
const emphasize = (text: string): ReactNode[] =>
  text
    .split(/(【[^】]*】)/)
    .map((part, index) =>
      part.startsWith('【') ? <strong key={index}>{part.slice(1, -1)}</strong> : part
    )

/**
 * 版本更新公告：老用户更新后弹一次，点「知道了」不再出现。
 * 新用户已经有第一次使用说明，直接记为看过，不再叠一层弹窗。
 * 正在生成回答时先不弹，等生成完。
 */
export const UpdateNotice = () => {
  const t = useTranslate()
  const [open, setOpen] = useState(() => {
    if (noticeSeen()) {
      markNoticeSeen()
      return false
    }
    if (!acknowledged()) {
      markNoticeSeen()
      return false
    }
    return true
  })
  const splashDone = useSplashDone()
  const busy = useChatStore((state) => Object.keys(state.streaming).length > 0)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!open || !splashDone || busy) {
      return
    }
    const timer = setTimeout(() => setReady(true), 360)
    return () => clearTimeout(timer)
  }, [open, splashDone, busy])
  useEffect(() => {
    const syncSeen = (event: StorageEvent) => {
      if (event.key === NOTICE_KEY && noticeSeen()) {
        setOpen(false)
      }
    }
    window.addEventListener('storage', syncSeen)
    return () => window.removeEventListener('storage', syncSeen)
  }, [])
  if (!open || !ready) {
    return null
  }
  const confirm = () => {
    markNoticeSeen()
    haptic()
    setOpen(false)
  }
  const items = [
    {
      icon: <IconDataOutline16 />,
      title: t('updateV132Storage'),
      text: t('updateV132StorageNote'),
      key: true,
    },
    {
      icon: <IconDarkOutline16 />,
      title: t('updateV132Theme'),
      text: t('updateV132ThemeNote'),
      key: true,
    },
    {
      icon: <IconEditOutline16 />,
      title: t('updateV132Layout'),
      text: t('updateV132LayoutNote'),
      key: true,
    },
    {
      icon: <IconSearchOutline16 />,
      title: t('updateV132Search'),
      text: t('updateV132SearchNote'),
      key: true,
    },
  ]
  return (
    <Modal
      title={
        <div className={styles.hero}>
          <span className={styles.heading}>{t('updateTitle', { version: NOTICE_VERSION })}</span>
          <em className={styles.motto}>{t('updateSubtitle')}</em>
        </div>
      }
      className={styles.dialog}
      onClose={confirm}
      footer={
        <Button size="m" block onClick={confirm}>
          {t('updateConfirm')}
        </Button>
      }
    >
      <ol className={clsx(styles.body, styles.compact)}>
        {items.map((item, index) => (
          <li
            key={item.title}
            className={clsx(styles.item, item.key && styles.itemKey)}
            style={{ '--i': index } as CSSProperties}
          >
            <span className={clsx(styles.icon, 'white-glass')} aria-hidden="true">
              {item.icon}
            </span>
            <div className={styles.itemBody}>
              <div className={styles.itemTitle}>{item.title}</div>
              {item.text ? <p>{emphasize(item.text)}</p> : null}
            </div>
          </li>
        ))}
      </ol>
    </Modal>
  )
}
