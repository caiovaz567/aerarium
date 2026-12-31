import { animate, type AnimationOptions } from 'motion'
import { wakeLens } from './lensEngine'

/** No movement: the person asked for less, or the browser cannot. */
export const still = () =>
  typeof Element.prototype.animate !== 'function' ||
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

interface From {
  readonly x?: number
  readonly y?: number
  readonly scale?: number
  readonly opacity?: number
}

/** Something springs into place from where it was (or from nearby). */
export function springFrom(
  node: Element | null | undefined,
  from: From,
  options: AnimationOptions = {},
) {
  if (!node || still()) return
  const frames = Object.fromEntries(
    Object.entries(from).map(([key, value]) => [
      key,
      [value, key === 'scale' || key === 'opacity' ? 1 : 0],
    ]),
  )
  wakeLens(900)
  animate(node, frames, {
    type: 'spring',
    visualDuration: 0.38,
    bounce: 0.2,
    ...options,
  })
}

/** Rows come in one after the other, fast enough to never wait for. */
export function springRows(root: Element | null, selector: string) {
  if (!root || still()) return
  root.querySelectorAll(selector).forEach((row, index) => {
    if (index < 14)
      springFrom(row, { y: 14, opacity: 0 }, { delay: index * 0.02, bounce: 0 })
  })
}

/** The first time a screen shows: all at once and in place, nothing jumps. */
export function fadeRows(root: Element | null, selector: string) {
  if (!root || still()) return
  root.querySelectorAll(selector).forEach((row) => {
    row.animate([{ opacity: 0 }, {}], { duration: 260, easing: 'ease-out' })
  })
}

/** Goes away, then calls back; right away with reduced motion. */
export function leave(node: HTMLElement | null, y: number, done: () => void) {
  if (!node || still()) return done()
  wakeLens(400)
  node
    .animate(
      [{}, { transform: `translateY(${y}px) scale(0.95)`, opacity: 0 }],
      { duration: 170, easing: 'ease-in', fill: 'forwards' },
    )
    .finished.then(done, done)
}

/**
 * A dialog follows its content: when that grows or shrinks, the height moves to
 * the new one instead of jumping. Returns the way to stop watching.
 */
export function followHeight(node: HTMLElement | null) {
  if (!node || still()) return
  let height = node.offsetHeight
  let screen = window.innerHeight
  let running: Animation | null = null
  const check = () => {
    if (running) return
    const from = height
    const to = node.offsetHeight
    height = to
    // Turning the phone or its keyboard is not the content changing.
    const turned = screen !== window.innerHeight
    screen = window.innerHeight
    if (turned || !from || Math.abs(to - from) < 2) return
    wakeLens(600)
    running = node.animate([{ height: `${from}px` }, { height: `${to}px` }], {
      duration: 420,
      easing: 'cubic-bezier(0.45, 0, 0.15, 1)',
    })
    running.onfinish = () => {
      running = null
      // The content may have changed again meanwhile.
      check()
    }
  }
  // Told right after the change and before it is painted: nothing flashes.
  const watcher = new MutationObserver(check)
  watcher.observe(node, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['class', 'hidden', 'aria-expanded'],
  })
  // What changes its size smoothly by itself (a keyboard, a CSS transition) is
  // only noted down, so the next change starts from the right height.
  const sizes = new ResizeObserver(() => {
    if (!running) height = node.offsetHeight
  })
  sizes.observe(node)
  return () => {
    watcher.disconnect()
    sizes.disconnect()
    running?.cancel()
  }
}

/**
 * A block of the page goes away for good: it fades while what is below comes up
 * into its place, then calls back.
 */
export function fold(node: HTMLElement | null, done: () => void) {
  if (!node || still()) return done()
  const height = node.offsetHeight
  const gap = parseFloat(getComputedStyle(node.parentElement!).rowGap) || 0
  wakeLens(600)
  node.style.overflow = 'clip'
  node
    .animate(
      [
        { height: `${height}px`, opacity: 1 },
        { opacity: 0, offset: 0.5 },
        { height: 0, paddingBlock: 0, marginBlock: `0 -${gap}px`, opacity: 0 },
      ],
      {
        duration: 420,
        easing: 'cubic-bezier(0.45, 0, 0.15, 1)',
        fill: 'forwards',
      },
    )
    .finished.then(done, done)
}
