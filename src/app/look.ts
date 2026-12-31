import { useSyncExternalStore } from 'react'
import { readTheme } from './theme'

/**
 * How the app looks, picked per device in Ajustes. "atual" ("Antigo" on the
 * screen) is the app as it was before; the glass ones open Meses as the wallet (features/carteira).
 */
export type Look =
  'atual' | 'paisagem' | 'cristal' | 'grafite' | 'ambar' | 'cidade'
export type GlassLook = Exclude<Look, 'atual'>
export type Shade = 'light' | 'dark'

export const LOOKS: readonly {
  readonly key: Look
  readonly name: string
  readonly detail: string
}[] = [
  {
    key: 'paisagem',
    name: 'Paisagem',
    detail: 'Colina e rio, de dia e à luz da lua',
  },
  {
    key: 'cristal',
    name: 'Cristal',
    detail: 'Vidro limpo, com luz branca na borda',
  },
  {
    key: 'grafite',
    name: 'Grafite',
    detail: 'Cinza escuro, e azul de névoa no claro',
  },
  {
    key: 'ambar',
    name: 'Âmbar',
    detail: 'Vidro fumê e champanhe',
  },
  {
    key: 'cidade',
    name: 'Cidade',
    detail: 'Prédios de dia, janelas acesas de noite',
  },
  { key: 'atual', name: 'Antigo', detail: 'O app como era antes' },
]

const KEY = 'aerarium.visual'
/** Said on window when the look or the theme changes on this device. */
export const LOOK_EVENT = 'aerarium:visual'

/** What was picked when the device cannot keep it (private mode). */
let unsaved: Look | null = null

export function readLook(): Look {
  if (unsaved) return unsaved
  try {
    const saved = localStorage.getItem(KEY)
    const known = LOOKS.find((item) => item.key === saved)
    if (known) return known.key
  } catch {
    /* private mode: the app as it always was */
  }
  return 'atual'
}

/** What the app looks like until the person picks another. */
const FIRST_LOOK: Look = 'paisagem'
/** Still to be told that the look is new (LookTip.tsx). */
const TIP = 'aerarium.visual.dica'

/**
 * Settled once, when the app opens: everybody starts in Paisagem, from the
 * login on. A device that already used the app is also told about it, and that
 * the old look is still there.
 */
export function settleLook() {
  try {
    if (localStorage.getItem(KEY)) return
    const used = Object.keys(localStorage).some((key) =>
      /^(aerarium\.|sb-)/.test(key),
    )
    localStorage.setItem(KEY, FIRST_LOOK)
    if (used) localStorage.setItem(TIP, '1')
  } catch {
    /* private mode: the app as it was before */
  }
}

export function hasLookTip() {
  try {
    return localStorage.getItem(TIP) !== null
  } catch {
    return false
  }
}
export function dropLookTip() {
  try {
    localStorage.removeItem(TIP)
  } catch {
    /* private mode: there was none */
  }
}

const DARK = '(prefers-color-scheme: dark)'

/** Light or dark right now, with "automático" already decided by the device. */
export function currentShade(): Shade {
  const theme = readTheme()
  if (theme !== 'system') return theme
  return window.matchMedia(DARK).matches ? 'dark' : 'light'
}

/** <html data-look data-shade>, which glass.css follows; nothing for "atual". */
export function applyLook(
  look: Look = readLook(),
  root: HTMLElement = document.documentElement,
) {
  if (look === 'atual') {
    delete root.dataset.look
    delete root.dataset.shade
    delete root.dataset.installed
    return
  }
  root.dataset.look = look
  root.dataset.shade = currentShade()
  // Opened from the home screen: the picture has the whole screen to itself.
  root.toggleAttribute(
    'data-installed',
    (navigator as { standalone?: boolean }).standalone === true ||
      window.matchMedia('(display-mode: standalone)').matches,
  )
}

// The theme changing (theme.ts) changes the shade, whatever is on screen.
window.addEventListener(LOOK_EVENT, () => applyLook())

export function saveLook(look: Look) {
  unsaved = null
  // Whoever picks a look already knows there are others.
  dropLookTip()
  try {
    localStorage.setItem(KEY, look)
  } catch {
    unsaved = look
  }
  applyLook(look)
  window.dispatchEvent(new Event(LOOK_EVENT))
}

function subscribe(onChange: () => void) {
  const update = () => {
    applyLook()
    onChange()
  }
  const query = window.matchMedia(DARK)
  query.addEventListener('change', update)
  window.addEventListener(LOOK_EVENT, update)
  return () => {
    query.removeEventListener('change', update)
    window.removeEventListener(LOOK_EVENT, update)
  }
}

/** The look in use, and whether it is a glass one (the wallet). */
export function useLook() {
  const look = useSyncExternalStore(subscribe, readLook)
  const shade = useSyncExternalStore(subscribe, currentShade)
  return { look, shade, glass: look !== 'atual' } as const
}
