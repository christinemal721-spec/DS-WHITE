import { useLayoutEffect, useRef, useState } from 'react'

// 一个按需运行的帧循环。普通段落小步更新，复杂块合批，避免两次定时器相互等待。
export const useSmoothStream = (content: string, active: boolean) => {
  const [shown, setShown] = useState(active ? '' : content)
  const last = useRef(0)
  const pending = useRef(0)
  const cost = useRef(0)
  const compatible = active && content.startsWith(shown)

  useLayoutEffect(() => {
    if (pending.current) {
      cost.current = Math.min(32, performance.now() - pending.current)
      pending.current = 0
    }
  }, [shown])

  useLayoutEffect(() => {
    if (!active || !compatible) {
      last.current = 0
      cost.current = 0
      setShown(content)
      return
    }
    if (shown.length === content.length) {
      return
    }
    const tail = content.slice(-500)
    const complex = /(^|\n)\s*(?:~~~|```|\$\$|\|)|\|.+\|/.test(tail)
    const interval = Math.max(complex ? 62 : 26, cost.current * 2)
    let frame = 0
    const tick = (now: number) => {
      const elapsed = now - last.current
      if (last.current && elapsed < interval) {
        frame = requestAnimationFrame(tick)
        return
      }
      const backlog = content.length - shown.length
      // 以时间计算步长，慢帧和突发数据会自动追赶。
      const dt = Math.min(68, Math.max(interval, elapsed))
      const step = Math.max(1, Math.round(dt / 23), Math.ceil(backlog * dt / 145), backlog - 140)
      let end = Math.min(content.length, shown.length + step)
      const code = content.charCodeAt(end - 1)
      if (code >= 0xd800 && code <= 0xdbff) {
        end++
      }
      pending.current = performance.now()
      last.current = now
      setShown(content.slice(0, end))
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [active, content, shown, compatible])

  return active && compatible ? shown : content
}
