import { Switch } from '../base/Switch.js'
import clsx from 'clsx'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useExitGhost } from '../../utils/exitGhost.js'
import { useTranslate } from '../../i18n/index.js'
import { getVisibleMessages } from '../../services/chat/branches.js'
import { buildSummary, estimateTokens } from '../../services/chat/context.js'
import { getContextRounds, getReplyText } from '../../services/chat/reply.js'
import {
  setContextCompress,
  setContextExcluded,
  setContextExcludedExact,
  setContextExcludedMany,
} from '../../services/chat/store.js'
import type { AssistantMessage, Session, UserMessage } from '../../services/chat/types.js'
import { validCompaction } from '../../services/chat/compaction.js'
import { setAutoCompact, useSettings } from '../../services/settings.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import styles from './ContextPanel.module.css'
import { useEdgeSwipeBack } from '../historySearch/useEdgeSwipeBack.js'

/** 只取开头一小段再压空白：长回复整段跑正则，几百轮下来很慢 */
const preview = (text: string) => {
  const line = (text || '').slice(0, 200).replace(/\s+/g, ' ').trim()
  return line.length > 72 ? `${line.slice(0, 72)}…` : line
}

// 每条消息的 token 估算和预览只算一次：消息对象不变就直接复用
const userCache = new WeakMap<UserMessage, { tokens: number; text: string }>()
const replyCache = new WeakMap<AssistantMessage, { tokens: number; text: string }>()
const userInfo = (user: UserMessage) => {
  let info = userCache.get(user)
  if (!info) {
    info = {
      tokens: estimateTokens(user.content),
      text: preview(user.content),
    }
    userCache.set(user, info)
  }
  return info
}
const replyInfo = (reply: AssistantMessage) => {
  let info = replyCache.get(reply)
  if (!info) {
    const text = getReplyText(reply)
    info = { tokens: estimateTokens(text), text: preview(text) }
    replyCache.set(reply, info)
  }
  return info
}
const roundTokens = ([user, reply]: [UserMessage, AssistantMessage]) =>
  userInfo(user).tokens + replyInfo(reply).tokens

/** 每行固定高度（两行文字 + 上下留白 + 分隔线），长列表只渲染屏幕附近的行 */
const ROW_HEIGHT = 66
/** 超过这么多轮才按窗口渲染；少的时候全部画出来 */
const WINDOW_FROM = 120
/** 窗口上下各多画几行，快速滑动时不露白 */
const OVERSCAN = 12

// 按已纳入且尚未整理的轮数给出常用值，末项始终能覆盖全部可压缩轮次。
const quickCounts = (count: number) => {
  if (count < 2) {
    return []
  }
  const candidates =
    count <= 20
      ? [1, 3, 5, 10]
      : count <= 100
        ? [5, 10, 20, 50]
        : count <= 500
          ? [10, 50, 100, 250]
          : [100, 500, 1000, 1500]
  return [...candidates.filter((n) => n < count), count]
}
/** 「最近 N 轮」的快捷范围，从大到小 */
const RECENT_COUNTS = [20, 10, 5]
/** 上下文窗口上限（DeepSeek 1M） */
const WINDOW = 1_000_000

/** token 数加千分位，好读 */
const fmt = (value: number) => Math.round(value).toLocaleString('en-US')

/**
 * 上下文管理：顶部只回答「这次大概要发多少」，下面分两块——
 * 压缩早期对话（步进器 + 常用值 + 自动压缩开关），和发送哪些轮次（范围分段 + 逐轮勾选）。
 * 说明文字平时收起，点标题旁的「?」再看。
 */
export const ContextPanel = ({ session, onClose }: { session: Session; onClose: () => void }) => {
  const t = useTranslate()
  const maskRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLElement>(null)
  const topRef = useRef<HTMLButtonElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  useExitGhost(maskRef)
  useExitGhost(panelRef)
  // 和搜索页一样：从左边缘右滑返回
  useEdgeSwipeBack(
    panelRef,
    true,
    () => {},
    () => {
      panelRef.current?.setAttribute('data-no-exit', '')
      onClose()
    }
  )
  const rounds = useMemo(() => getContextRounds(getVisibleMessages(session)), [session])
  const excluded = useMemo(() => new Set(session.contextExcluded ?? []), [session.contextExcluded])
  const compress = session.contextCompress ?? 0
  const official = useSettings((state) => state.apiSource === 'deepseek')
  const autoCompact = useSettings((state) => state.autoCompact)
  const compaction = useMemo(
    () => (autoCompact ? validCompaction(session, getVisibleMessages(session)) : undefined),
    [session, autoCompact]
  )
  const compactedIds = useMemo(() => new Set(compaction?.msgIds ?? []), [compaction])
  // 输入框里的文字：允许暂时为空，失焦后回到实际值
  const [typed, setTyped] = useState<string | null>(null)
  const [showHelp, setShowHelp] = useState(false)
  /** 打开自动压缩前先确认：它是全局设置，对所有对话生效 */
  const [confirmingAuto, setConfirmingAuto] = useState(false)

  const allIds = useMemo(() => rounds.map(([user]) => user.id), [rounds])
  // 长列表按窗口渲染：用两个矩形现算「列表上有多少落在面板可视区里」，
  // 不依赖 scrollTop 属于谁——列表自己滚、还是面板滚，都算得对
  const listRef = useRef<HTMLDivElement>(null)
  // 只保存行号，避免把入场动画中的亚像素偏移反复写回 React。
  const [view, setView] = useState({ start: 0, end: Math.ceil(900 / ROW_HEIGHT) })
  const windowed = rounds.length > WINDOW_FROM
  const measure = useCallback(() => {
    const box = scrollRef.current
    const list = listRef.current
    if (!box || !list) {
      return
    }
    const boxRect = box.getBoundingClientRect()
    const listRect = list.getBoundingClientRect()
    const visibleTop = Math.max(listRect.top, boxRect.top)
    const visibleBottom = Math.min(listRect.bottom, boxRect.bottom)
    // 行在列表内容里的坐标：列表自己滚过多少也要算进去
    const top = Math.max(0, visibleTop - listRect.top + list.scrollTop)
    const height = Math.max(1, visibleBottom - visibleTop)
    const start = Math.floor(top / ROW_HEIGHT)
    const end = Math.ceil((top + height) / ROW_HEIGHT)
    setView((prev) => (prev.start === start && prev.end === end ? prev : { start, end }))
  }, [])
  useEffect(() => {
    const box = scrollRef.current
    const list = listRef.current
    if (!box || !list || !windowed) {
      return
    }
    let frame = 0
    const schedule = () => {
      if (frame) {
        return
      }
      // 排一帧再量：同一帧里多次滚动只量一次；执行完必须把 frame 清掉，否则永远不再排下一帧
      frame = requestAnimationFrame(() => {
        frame = 0
        measure()
      })
    }
    schedule()
    // 两个都监听：手机上滚面板，桌面上（或样式回退时）滚列表，都能收到
    box.addEventListener('scroll', schedule, { passive: true })
    list.addEventListener('scroll', schedule, { passive: true })
    const observer = new ResizeObserver(schedule)
    observer.observe(box)
    observer.observe(list)
    // 压缩结果、说明和自动整理提示会推移列表，但不改变滚动容器自身的尺寸。
    // 监听这些卡片的尺寸；所有测量统一经由 schedule，渲染提交时不再同步写状态。
    for (const card of Array.from(box.children)) {
      observer.observe(card)
    }
    return () => {
      cancelAnimationFrame(frame)
      box.removeEventListener('scroll', schedule)
      list.removeEventListener('scroll', schedule)
      observer.disconnect()
    }
  }, [measure, windowed, showHelp, rounds.length])
  const first = windowed ? Math.min(rounds.length - 1, Math.max(0, view.start - OVERSCAN)) : 0
  const last = windowed
    ? Math.min(rounds.length, Math.max(first + 1, view.end + OVERSCAN))
    : rounds.length

  // 和发请求时的顺序一致：先去掉排除的轮次和已自动整理的轮次，再把最早 N 轮换成摘要
  const stats = useMemo(() => {
    const included = rounds.filter(([user]) => !excluded.has(user.id))
    const live = included.filter(([user]) => !compactedIds.has(user.id))
    const manual = live.slice(0, compress)
    const before = manual.reduce((sum, round) => sum + roundTokens(round), 0)
    const summary = manual.length ? buildSummary(manual) : ''
    const after = summary ? estimateTokens(`【早期对话摘要】\n${summary}`) : 0
    const liveTotal = live.reduce((sum, round) => sum + roundTokens(round), 0)
    const memory = compaction ? estimateTokens(compaction.text) : 0
    return {
      available: live.length,
      includedCount: included.length,
      manualCount: manual.length,
      manualIds: new Set(manual.map(([user]) => user.id)),
      compactedIncluded: included.filter(([user]) => compactedIds.has(user.id)).length,
      before,
      after,
      sent: liveTotal - before + after + memory,
    }
  }, [rounds, excluded, compactedIds, compress, compaction])
  const { before, after, sent, manualIds } = stats
  const countShown = Math.min(compress, stats.available)
  const shortcuts = quickCounts(stats.available)
  const ratio = sent / WINDOW
  const level = ratio > 0.9 ? 'danger' : ratio > 0.7 ? 'warn' : 'normal'
  const compressedCount = stats.manualCount + stats.compactedIncluded

  // 当前勾选正好是「全部」或「最近 N 轮」时，分段控件高亮对应项
  const activeRange = useMemo(() => {
    if (rounds.length === 0) {
      return null
    }
    if (allIds.every((id) => !excluded.has(id))) {
      return 'all'
    }
    for (const count of RECENT_COUNTS) {
      const keep = allIds.slice(-count)
      const drop = allIds.slice(0, -count)
      if (keep.every((id) => !excluded.has(id)) && drop.every((id) => excluded.has(id))) {
        return count
      }
    }
    return null
  }, [rounds.length, allIds, excluded])

  const applyCompress = (value: number) => {
    const next = Math.max(0, Math.min(stats.available, Math.floor(value) || 0))
    setContextCompress(session.id, next)
  }

  const toggleAuto = () => {
    if (autoCompact) {
      setAutoCompact(false)
    } else {
      setConfirmingAuto(true)
    }
  }

  /** 把第 index 轮（从 0 数）滚到可视区中间偏上；两个可能的滚动容器都喂一次，谁的溢出谁动 */
  const scrollToRound = (index: number) => {
    requestAnimationFrame(() => {
      const box = scrollRef.current
      const list = listRef.current
      if (!box || !list || index < 0) {
        return
      }
      const behavior = windowed ? 'auto' : 'smooth'
      const rowTop = index * ROW_HEIGHT
      list.scrollTo({
        top: Math.max(0, rowTop - list.clientHeight / 2 + ROW_HEIGHT / 2),
        behavior,
      })
      if (box.scrollHeight > box.clientHeight) {
        const listTop =
          list.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop
        box.scrollTo({
          top: Math.max(0, listTop + rowTop - box.clientHeight / 2 + ROW_HEIGHT / 2),
          behavior,
        })
      }
    })
  }

  /** 只带最近 count 轮：更早的全部取消勾选 */
  const keepRecent = (count: number) => {
    setContextExcludedExact(session.id, allIds.slice(0, -count))
    // 卡片内的列表滚到保留的第一轮，一眼看到从哪里开始
    scrollToRound(Math.max(0, allIds.length - count))
  }

  const ranges: {
    key: 'all' | number
    label: string
    aria: string
    pick: () => void
  }[] = [
    {
      key: 'all',
      label: t('contextRangeAll'),
      aria: t('contextAllOn'),
      pick: () => setContextExcludedExact(session.id, []),
    },
    ...RECENT_COUNTS.filter((count) => count < rounds.length).map((count) => ({
      key: count,
      label: t('contextRangeRecent', { count }),
      aria: t('contextLastN', { count }),
      pick: () => keepRecent(count),
    })),
  ]

  const shownCount = typed ?? String(countShown)

  return (
    <>
      <div ref={maskRef} data-motion="fade" className={styles.mask} onClick={onClose} />
      <aside
        ref={panelRef}
        data-motion="panel"
        className={styles.panel}
        role="dialog"
        aria-label={t('contextManagerTitle')}
      >
        <header className={styles.head}>
          <h2 className={styles.title}>{t('contextManagerTitle')}</h2>
          <button
            type="button"
            className={clsx(styles.help, showHelp && styles.helpOn)}
            aria-label={t('contextHelp')}
            aria-expanded={showHelp}
            onClick={() => setShowHelp((value) => !value)}
          >
            ?
          </button>
          <div className={styles.headSpacer} />
          <button type="button" className="ocean-to-top" ref={topRef} hidden
            aria-label={t('contextBackTop')} title={t('contextBackTop')}
            onClick={() => {
              const box = scrollRef.current
              if (!box) return
              const jump = windowed || matchMedia('(prefers-reduced-motion: reduce)').matches
              box.scrollTo({ top: 0, behavior: jump ? 'instant' : 'smooth' })
            }}>
            <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor"
              strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 3h12M10 17V7m-5 5 5-5 5 5" />
            </svg>
            <span>{t('contextBackTop')}</span>
          </button>
          <button
            className={styles.close}
            type="button"
            onClick={onClose}
            aria-label={t('close')}
          >
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
              <path
                d="M4.5 4.5l9 9M13.5 4.5l-9 9"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </header>

        <div ref={scrollRef} className={styles.scroll}
          onScroll={(event) => {
            const button = topRef.current
            const hide = event.currentTarget.scrollTop < 100
            if (button && button.hidden !== hide) button.hidden = hide
          }}>
          {showHelp ? (
            <div className={styles.helpBox}>
              {(
                [
                  ['contextEstimateLabel', 'contextHelpEstimate'],
                  ['contextCompressTitle', 'contextCompressHint'],
                  ['contextAutoCompress', 'contextAutoCompressHint'],
                  ['contextRangeTitle', 'contextHint'],
                ] as const
              ).map(([title, body]) => (
                <p key={title}>
                  <strong>{t(title)}</strong>
                  {t(body)}
                </p>
              ))}
            </div>
          ) : null}

          {/* 用量：这次大概要发多少 */}
          <section className={styles.card}>
            <div className={styles.label}>{t('contextEstimateLabel')}</div>
            <div className={styles.big}>
              <span className={styles.bigNumber}>{fmt(sent)}</span>
              <span className={styles.bigUnit}>tokens</span>
            </div>
            <div className={styles.meter}>
              <div
                className={clsx(styles.meterFill, styles[`meter_${level}`])}
                style={{
                  width: `${Math.max(sent ? 1.5 : 0, Math.min(100, ratio * 100)).toFixed(1)}%`,
                }}
              />
            </div>
            <div className={styles.meterLegend}>
              <span>{t('contextUsage', { percent: (ratio * 100).toFixed(1) })}</span>
              <span>{t(official ? 'contextLimit' : 'contextReference')}</span>
            </div>
            <div className={styles.tags}>
              <span className={styles.tag}>
                {t('contextIncludedChip', { count: stats.includedCount })}
              </span>
              <span className={clsx(styles.tag, styles.tagAccent)}>
                {t('contextCompressedChip', { count: compressedCount })}
              </span>
              <span className={styles.tag}>
                {t('contextExcludedChip', {
                  count: rounds.length - stats.includedCount,
                })}
              </span>
            </div>
          </section>

          {/* 压缩早期对话 */}
          <section className={styles.card}>
            <div className={styles.cardHead}>
              <h3 className={styles.cardTitle}>{t('contextCompressTitle')}</h3>
              <span className={styles.cardSub}>{t('contextCompressSub')}</span>
            </div>
            <div className={styles.stepRow}>
              <span className={styles.stepWord}>{t('contextCompressEarliest')}</span>
              <div className={styles.stepper}>
                <button
                  type="button"
                  disabled={!countShown}
                  aria-label={t('contextCompressLess')}
                  onClick={() => {
                    setTyped(null)
                    applyCompress(countShown - 1)
                  }}
                >
                  −
                </button>
                <input
                  type="text"
                  inputMode="numeric"
                  disabled={!stats.available}
                  aria-label={t('contextCompressCount')}
                  value={shownCount}
                  onChange={(event) => {
                    const digits = event.target.value.replace(/\D/g, '').slice(0, 5)
                    setTyped(digits)
                    applyCompress(digits ? Number(digits) : 0)
                  }}
                  onFocus={(event) => event.target.select()}
                  onBlur={() => setTyped(null)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.currentTarget.blur()
                    }
                  }}
                />
                <button
                  type="button"
                  disabled={countShown >= stats.available}
                  aria-label={t('contextCompressMore')}
                  onClick={() => {
                    setTyped(null)
                    applyCompress(countShown + 1)
                  }}
                >
                  +
                </button>
              </div>
              <span className={styles.stepWord}>{t('contextCompressRounds')}</span>
            </div>
            {shortcuts.length > 0 && (
              <div className={styles.quick}>
                {shortcuts.map((count) => (
                  <button
                    key={count}
                    type="button"
                    className={clsx(countShown === count && styles.quickOn)}
                    onClick={() => {
                      setTyped(null)
                      applyCompress(count)
                    }}
                  >
                    {count}
                  </button>
                ))}
              </div>
            )}
            {stats.manualCount > 0 ? (
              <div className={styles.result} aria-live="polite">
                <div className={styles.resultText}>
                  <div className={styles.resultMain}>
                    {fmt(before)} <span>→</span> {fmt(after)}
                  </div>
                  <div className={styles.resultSub}>
                    {after > before
                      ? t('usageIncrease', { amount: fmt(after - before) })
                      : after === before
                        ? t('usageSame')
                        : t('contextCompressSaved', {
                            count: stats.manualCount,
                            saved: fmt(before - after),
                          })}
                  </div>
                </div>
                <button
                  type="button"
                  className={styles.resultClear}
                  onClick={() => {
                    setTyped(null)
                    applyCompress(0)
                  }}
                >
                  {t('contextCompressClear')}
                </button>
              </div>
            ) : null}
            <div className={styles.divider} />
            <div className={styles.autoRow}>
              <div className={styles.autoText}>
                <div className={styles.autoTitle}>{t('contextAutoCompress')}</div>
                <div className={styles.autoSub}>{t('contextAutoSub')}</div>
              </div>
              <Switch label={t('contextAutoCompress')} value={autoCompact} onChange={toggleAuto} />
            </div>
            {/* 两种压缩同时开着时，说明它们怎么叠加 */}
            {autoCompact && countShown > 0 ? (
              <p className={styles.stackNote}>{t('contextStackNote', { count: countShown })}</p>
            ) : null}
          </section>

          {/* 发送哪些轮次 */}
          <section className={clsx(styles.card, styles.rangeCard)}>
            <div className={styles.rangeHead}>
              <div className={styles.rangeTitle}>
                <h3 className={styles.cardTitle}>{t('contextRangeTitle')}</h3>
                <span className={styles.cardSub}>{t('contextRangeSub')}</span>
              </div>
              <button
                type="button"
                className={styles.clearAll}
                disabled={rounds.length === 0 || stats.includedCount === 0}
                onClick={() => setContextExcludedMany(session.id, allIds, true)}
              >
                {t('contextClearAll')}
              </button>
            </div>
            {rounds.length > 0 && (
              <div className={styles.segment} role="radiogroup" aria-label={t('contextRangeTitle')}>
                {ranges.map((range) => (
                  <button
                    key={range.key}
                    type="button"
                    role="radio"
                    aria-checked={activeRange === range.key}
                    aria-label={range.aria}
                    className={clsx(activeRange === range.key && styles.segmentOn)}
                    onClick={range.pick}
                  >
                    {range.label}
                  </button>
                ))}
              </div>
            )}
            <div ref={listRef} className={styles.list}>
              {rounds.length === 0 ? (
                <div className={styles.empty}>{t('contextEmpty')}</div>
              ) : (
                <>
                  {first > 0 ? (
                    <div aria-hidden="true" style={{ height: first * ROW_HEIGHT }} />
                  ) : null}
                  {rounds.slice(first, last).map(([user, reply], offset) => (
                    <RoundRow
                      key={user.id}
                      sessionId={session.id}
                      id={user.id}
                      index={first + offset + 1}
                      on={!excluded.has(user.id)}
                      question={
                        userInfo(user).text ||
                        (user.files.length ? t('contextAttachmentOnly') : '…')
                      }
                      answer={replyInfo(reply).text || '…'}
                      tokens={fmt(roundTokens([user, reply]))}
                      tag={
                        compactedIds.has(user.id)
                          ? t('contextCompactedTag')
                          : manualIds.has(user.id)
                            ? t('contextSqueezedTag')
                            : ''
                      }
                    />
                  ))}
                  {last < rounds.length ? (
                    <div
                      aria-hidden="true"
                      style={{ height: (rounds.length - last) * ROW_HEIGHT }}
                    />
                  ) : null}
                </>
              )}
            </div>
          </section>
        </div>
      </aside>
      {confirmingAuto ? (
        <Modal
          title={t('contextAutoConfirmTitle')}
          onClose={() => setConfirmingAuto(false)}
          footer={
            <>
              <Button variant="outlined" size="m" onClick={() => setConfirmingAuto(false)}>
                {t('cancel')}
              </Button>
              <Button
                size="m"
                onClick={() => {
                  setAutoCompact(true)
                  setConfirmingAuto(false)
                }}
              >
                {t('contextAutoConfirmOk')}
              </Button>
            </>
          }
        >
          {t('contextAutoConfirmDescription')}
        </Modal>
      ) : null}
    </>
  )
}

/** 一行轮次：只收基本类型，别的行变了它不会跟着重渲染 */
const RoundRow = memo(function RoundRow({
  sessionId,
  id,
  index,
  on,
  question,
  answer,
  tokens,
  tag,
}: {
  sessionId: string
  id: string
  index: number
  on: boolean
  question: string
  answer: string
  tokens: string
  tag: string
}) {
  return (
    <label data-round={id} className={clsx(styles.row, !on && styles.off)}>
      <input
        type="checkbox"
        className={styles.checkInput}
        checked={on}
        onChange={(event) => setContextExcluded(sessionId, id, !event.target.checked)}
      />
      <span className={styles.ring} aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
          <path
            d="M6.2 10.4l2.6 2.6 5-5.4"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      <span className={styles.body}>
        <span className={styles.line}>
          <span className={styles.index}>{index}</span>
          <span className={styles.user}>{question}</span>
        </span>
        <span className={styles.reply}>{answer}</span>
      </span>
      <span className={styles.side}>
        <span className={styles.tokens}>{tokens}</span>
        {tag ? <span className={styles.compactTag}>{tag}</span> : null}
      </span>
    </label>
  )
})
