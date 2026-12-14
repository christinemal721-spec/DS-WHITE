/** 页面或输入框里是否有正在进行的文字选区（长按选择、拖动选区手柄）。 */
export const hasActiveTextSelection = (): boolean => {
  const active = document.activeElement
  if (active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement) {
    try {
      if (active.selectionStart !== null && active.selectionStart !== active.selectionEnd) {
        return true
      }
    } catch {
      // number / date 等输入框没有选区
    }
  }
  const selection = document.getSelection()
  return selection !== null && selection.rangeCount > 0 && !selection.isCollapsed
}

/** 监听文字选区变化（开始选择、拖动、清空）。 */
export const onTextSelectionChange = (handler: () => void): (() => void) => {
  document.addEventListener('selectionchange', handler)
  // Safari 的输入框选区变化不一定发 selectionchange，补一个 select 捕获
  document.addEventListener('select', handler, true)
  return () => {
    document.removeEventListener('selectionchange', handler)
    document.removeEventListener('select', handler, true)
  }
}
