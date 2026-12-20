/**
 * A single click pulse for controls. Animate independent scale, not transform:
 * controls such as the jump-to-bottom button rely on transform for positioning.
 * The inset tint works on transparent and gradient backgrounds alike. No DOM
 * ripple, extra hit target, persistent styles or change to the control's state.
 */
const controls =
  'button, a[href], [role="button"], [role="menuitem"], [role="option"], [role="switch"], [role="link"], [data-press-control]'
const running = new WeakMap<HTMLElement, Animation>()

export const setupPressFeedback = () => {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  document.addEventListener(
    'click',
    (event) => {
      const target = event.target instanceof Element ? event.target : null
      const control = target?.closest<HTMLElement>(controls)
      // Text fields, selection and the composer's existing focus/resize feedback stay untouched.
      if (
        !control ||
        control.matches(':disabled, [aria-disabled="true"]') ||
        target?.closest('input, textarea, select, [contenteditable="true"]') ||
        control.closest('[inert], [aria-hidden="true"]')
      ) {
        return
      }
      const old = running.get(control)
      if (old) {
        old.cancel()
      }
      const style = getComputedStyle(control)
      const shadow = style.boxShadow === 'none' ? '' : ', ' + style.boxShadow
      const color =
        style.getPropertyValue('--white-press-tint').trim() || 'rgba(100, 130, 200, .22)'
      const clear = 'inset 0 0 0 100vmax transparent' + shadow
      const tint = 'inset 0 0 0 100vmax ' + color + shadow
      // Scaling a full-width tab briefly adds a horizontal scrollbar on desktop.
      const scale = reducedMotion.matches || control.matches('[role="tab"]') ? '1' : '1.06'
      control.setAttribute('data-press-feedback', '')
      const animation = control.animate(
        [
          { scale: '1', boxShadow: clear, offset: 0 },
          { scale, boxShadow: tint, offset: 0.32 },
          { scale: '1', boxShadow: clear, offset: 1 },
        ],
        { duration: reducedMotion.matches ? 160 : 240, easing: 'ease-in-out' }
      )
      running.set(control, animation)
      const cleanup = () => {
        if (running.get(control) !== animation) {
          return
        }
        running.delete(control)
        control.removeAttribute('data-press-feedback')
      }
      animation.addEventListener('finish', cleanup, { once: true })
      animation.addEventListener('cancel', cleanup, { once: true })
    },
    { capture: true, passive: true }
  )
}
