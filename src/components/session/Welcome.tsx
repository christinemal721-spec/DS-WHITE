import { useEffect, useState } from 'react'
import { useIsMobile, useNoPageBounce } from '../../app/viewport.js'
import { useTranslate } from '../../i18n/index.js'

import { Signature } from '../base/Signature.js'
import { ChatInput } from '../chatInput/ChatInput.js'
import { MobileHeader } from './MobileHeader.js'
import styles from './Welcome.module.css'

const greetingKey = 'chat-demo:last-greeting'
let lastWasTide = false

/** 新对话：签名 + 问候 + 输入框。桌面端居中；移动端输入框吸底 */
/** 开屏后的第一次欢迎页已经用过「直接显示」，之后回到欢迎页照常书写 */
let splashConsumed = false

export const Welcome = () => {
  const t = useTranslate()
  // 冷启动时签名已经在开屏里写过一遍：这次欢迎页直接显示，之后再回到欢迎页照常书写
  // 这次打开播过开屏：欢迎页第一次出现时直接显示签名（开屏还在时由它接力过来），
  // 即使脚本加载慢、开屏已经先淡出，也不再重写一遍
  const [signatureMotion] = useState<'write' | 'still'>(() => {
    const splashed = (window as { __whiteSplash?: boolean }).__whiteSplash === true
    if (splashed && !splashConsumed) {
      splashConsumed = true
      return 'still'
    }
    return 'write'
  })
  const isMobile = useIsMobile()
  const isNarrow = typeof window !== 'undefined' && window.innerWidth < 440
  const ref = useNoPageBounce<HTMLDivElement>(isMobile)
  const [tide] = useState(() => {
    try { return localStorage.getItem(greetingKey) !== 'tide' }
    catch { return !lastWasTide }
  })
  useEffect(() => {
    lastWasTide = tide
    try { localStorage.setItem(greetingKey, tide ? 'tide' : 'back') } catch { /* memory only */ }
  }, [tide])
  const greeting = t(tide ? 'whiteFirstMeet' : 'whiteReturned')

  return (
    <div ref={ref} data-ocean-home="" className={styles.container}>
      {isMobile ? <MobileHeader /> : null}
      <div className={styles.welcome}>
        <div className={styles.hero}>
          <Signature
            className={styles.signature} tinted
            width={isNarrow ? 140 : 168}
            motion={signatureMotion}
            splashTarget={signatureMotion === 'still'}
            alt={t('whiteSignatureAlt')}
          />
          <div className="ocean-edition" aria-hidden="true">Ocean</div><div className={styles.greeting}>{greeting}</div>
        </div>
        <ChatInput sessionId={null} />
        {isMobile ? <div className={styles.caveat}>{t('contentCaveat')}</div> : null}
      </div>
    </div>
  )
}
