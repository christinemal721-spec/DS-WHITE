import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { hasActiveTextSelection, onTextSelectionChange } from '../utils/textSelection.js'

/** 窄于 768px 按移动端布局 */
const query = window.matchMedia('not all and (min-width: 768px)')

const subscribe = (onChange: () => void) => {
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

export const useIsMobile = () => useSyncExternalStore(subscribe, () => query.matches)

const isScrollable = (element: Element) => {
  if (element.scrollHeight <= element.clientHeight && element.scrollWidth <= element.clientWidth) {
    return false
  }
  const style = getComputedStyle(element)
  return /auto|scroll/.test(style.overflowY) || /auto|scroll/.test(style.overflowX)
}

/**
 * 移动端防整页回弹：只挂在不滚动的区域（顶栏、输入区、欢迎页）上。
 *
 * 以前是在 document 上挂非 passive 的 touchmove，iOS 因此每帧滚动都要等主线程
 * 跑完 JS 才能动，消息列表一忙就掉帧。现在消息列表不在任何非 passive 监听的
 * 区域内，滚动完全交给合成线程；整页本身由 CSS（overflow hidden +
 * overscroll-behavior none）锁住。
 */
export const useNoPageBounce = <T extends HTMLElement>(enabled: boolean) => {
  const ref = useRef<T>(null)
  useEffect(() => {
    const root = ref.current
    if (!enabled || !root) {
      return
    }
    const onMove = (event: TouchEvent) => {
      if (event.touches.length !== 1) {
        return
      }
      // 正在选择文字时把触摸交还给 WebKit，否则拖选区手柄会被 preventDefault 打断
      if (hasActiveTextSelection()) {
        return
      }
      // 输入框里的长按选字、拖光标也交给 WebKit；在文本框上拦 touchmove 会把选字手势打断
      if (
        event.target instanceof Element &&
        event.target.closest('textarea, input, [contenteditable="true"]')
      ) {
        return
      }
      // 只在本区域内往上找：输入框内容超出时仍可滚动。
      for (
        let element = event.target instanceof Element ? event.target : null;
        element && element !== root.parentElement;
        element = element.parentElement
      ) {
        if (isScrollable(element)) {
          return
        }
      }
      event.preventDefault()
    }
    root.addEventListener('touchmove', onMove, { passive: false })
    return () => root.removeEventListener('touchmove', onMove)
  }, [enabled])
  return ref
}

/** 移动端页面跟随视觉视口，键盘弹出后顶栏和输入框仍留在可见区域。 */
export const useMobileViewport = (enabled: boolean) => {
  const frameRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const frame = frameRef.current
    if (!enabled || !frame) {
      return
    }
    const viewport = window.visualViewport
    const inputSelector = 'textarea, input:not([type="file"])'
    let animationFrame = 0
    let width = window.innerWidth
    let restingHeight = window.innerHeight
    // Keep the photo's original crop through both keyboard transitions.
    let photoTimer = 0
    const releasePhoto = () => {
      window.clearTimeout(photoTimer)
      frame.style.removeProperty('--gm-photo-height')
    }
    const lockPhoto = () => {
      window.clearTimeout(photoTimer)
      if (!frame.style.getPropertyValue('--gm-photo-height')) {
        frame.style.setProperty('--gm-photo-height', Math.max(restingHeight, frame.clientHeight) + 'px')
      }
    }
    const onFocusOut = () => {
      scheduleFrame()
      window.clearTimeout(photoTimer)
      photoTimer = window.setTimeout(releasePhoto, 450)
    }
    // 记住上次写入的值：视口没变就不写样式，避免滚动时反复触发整页布局。
    let lastHeight = ''
    let lastTop = ''
    const reset = () => {
      frame.removeAttribute('data-keyboard')
      if (!lastHeight && !lastTop) {
        return
      }
      lastHeight = ''
      lastTop = ''
      frame.style.removeProperty('--app-viewport-height')
      frame.style.removeProperty('--app-viewport-top')
    }
    const update = () => {
      const inputFocused = Boolean(document.activeElement?.matches(inputSelector))
      // 双指缩放由浏览器处理，保持当前布局尺寸。
      if (viewport && viewport.scale !== 1) {
        return
      }
      // Some Android browsers resize both viewports. Focus can survive keyboard dismissal.
      if (width !== window.innerWidth) { releasePhoto() }
      if (width !== window.innerWidth || !inputFocused) {
        width = window.innerWidth
        restingHeight = window.innerHeight
      }
      const covered = Math.max(restingHeight, window.innerHeight) - (viewport?.height ?? window.innerHeight)
      const keyboard = inputFocused && covered > (frame.hasAttribute('data-keyboard') ? 80 : 110)
      frame.toggleAttribute('data-keyboard', keyboard)
      const height = `${viewport?.height ?? window.innerHeight}px`
      // 输入框里选字时 iOS 会反复调整视觉视口；同高度下只忽略选区引起的定位抖动，
      // 键盘弹出/收起造成的高度变化仍然必须跟上，否则整页会卡在旧高度。
      if (height === lastHeight && hasActiveTextSelection() && inputFocused) {
        return
      }
      // 失焦后直接恢复 CSS 的全高布局，不等 Safari 收键盘后的 resize。
      if (!keyboard) {
        reset()
        return
      }
      const top = `${viewport?.offsetTop ?? 0}px`
      if (height !== lastHeight) {
        lastHeight = height
        frame.style.setProperty('--app-viewport-height', height)
      }
      if (top !== lastTop) {
        lastTop = top
        frame.style.setProperty('--app-viewport-top', top)
      }
    }
    const scheduleFrame = () => {
      if (animationFrame) {
        return
      }
      animationFrame = requestAnimationFrame(() => {
        animationFrame = 0
        update()
      })
    }
    const onFocusIn = () => {
      if (document.activeElement?.matches(inputSelector)) {
        lockPhoto()
        scheduleFrame()
      }
    }

    update()
    viewport?.addEventListener('resize', scheduleFrame)
    viewport?.addEventListener('scroll', scheduleFrame)
    window.addEventListener('resize', scheduleFrame)
    document.addEventListener('focusin', onFocusIn)
    // 等点击和焦点切换完成，避免按钮移动、或切换输入框时短暂恢复全高。
    document.addEventListener('focusout', onFocusOut)
    // 选区结束后视口可能已变；补一次，让高度/位置回到正确状态。
    const offSelection = onTextSelectionChange(scheduleFrame)
    return () => {
      cancelAnimationFrame(animationFrame)
      viewport?.removeEventListener('resize', scheduleFrame)
      viewport?.removeEventListener('scroll', scheduleFrame)
      window.removeEventListener('resize', scheduleFrame)
      document.removeEventListener('focusin', onFocusIn)
      document.removeEventListener('focusout', onFocusOut)
      releasePhoto()
      offSelection()
      reset()
    }
  }, [enabled])

  return frameRef
}
