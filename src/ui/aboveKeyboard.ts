import { wakeLens } from '../glass/lensEngine'
import { still } from '../glass/spring'

/** Shorter than this is the browser's own bars, not a keyboard. */
const KEYBOARD = 120

/**
 * The phone's keyboard covers the page instead of shrinking it. While it is up,
 * a dialog glides to the part that is still seen, and back when it goes away.
 * Returns the way to stop.
 */
export function aboveKeyboard(
  wrap: HTMLElement | null,
  dialog: HTMLElement | null,
) {
  const seen = window.visualViewport
  if (!wrap || !dialog || !seen) return
  let moving: Animation | null = null
  const fit = () => {
    const before = dialog.getBoundingClientRect()
    // Zoomed in by hand is not a keyboard.
    const up = seen.scale < 1.01 && window.innerHeight - seen.height > KEYBOARD
    wrap.classList.toggle('typing', up)
    wrap.style.top = up ? `${seen.offsetTop}px` : ''
    wrap.style.bottom = up ? 'auto' : ''
    wrap.style.height = up ? `${seen.height}px` : ''
    wakeLens(500)
    moving?.cancel()
    moving = null
    const after = dialog.getBoundingClientRect()
    // It hangs from its bottom over the keyboard, and from its middle without.
    const by = up
      ? before.bottom - after.bottom
      : (before.top + before.bottom - after.top - after.bottom) / 2
    if (still() || Math.abs(by) + Math.abs(before.height - after.height) < 2)
      return
    const at = (height: number, y: number) => ({
      height: `${height}px`,
      maxHeight: `${height}px`,
      transform: `translateY(${y}px)`,
    })
    moving = dialog.animate([at(before.height, by), at(after.height, 0)], {
      duration: 320,
      easing: 'cubic-bezier(0.3, 0, 0.1, 1)',
    })
  }
  fit()
  seen.addEventListener('resize', fit)
  seen.addEventListener('scroll', fit)
  return () => {
    moving?.cancel()
    seen.removeEventListener('resize', fit)
    seen.removeEventListener('scroll', fit)
  }
}
