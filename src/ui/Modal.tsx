import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { useLook } from '../app/look'
import { Lens } from '../glass/Lens'
import { wakeLens } from '../glass/lensEngine'
import { followHeight, leave, springFrom } from '../glass/spring'
import { aboveKeyboard } from './aboveKeyboard'
import { CloseIcon } from './icons'

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** Dialogs open now, the top one last: only it answers the keyboard. */
const open: symbol[] = []
/** A list or a calendar is open: Esc is for it, not for the dialog behind. */
const listOpen = () =>
  typeof CSS !== 'undefined' &&
  CSS.supports('selector(:open)') &&
  document.querySelector('select:open, .datebook:popover-open') !== null
/** Pulling a glass dialog down by its header past this closes it. */
const PULL = 80

interface ModalProps {
  readonly title: string
  readonly onClose: () => void
  readonly children: ReactNode
  /** Buttons at the bottom, e.g. Cancelar and the main action. */
  readonly actions?: ReactNode
  /** Selector focused on open even on touch screens, to bring up the keyboard. */
  readonly initialFocus?: string
  /** Glass looks: shown in the header instead of the title (still read aloud). */
  readonly header?: ReactNode
  /** Glass looks: extra class, for a dialog with its own layout. */
  readonly className?: string
}

/**
 * Centered dialog: dimmed and blurred backdrop, short pop, Esc and backdrop
 * close, focus kept inside and returned on close. Mount it only while open.
 * In the glass looks it is one piece of glass as tall as its content, with a
 * close button, and it can be pulled down to close.
 */
export function Modal({
  title,
  onClose,
  children,
  actions,
  initialFocus,
  header,
  className = '',
}: ModalProps) {
  const { glass } = useLook()
  const titleId = useId()
  const wrap = useRef<HTMLDivElement>(null)
  const dialog = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  // Only the first render matters: focus is placed once, when the dialog opens.
  const focusTarget = useRef(initialFocus)

  const dismiss = useCallback(
    (from = 26) => {
      if (glass) leave(dialog.current, from, () => close.current())
      else close.current()
    },
    [glass],
  )
  const dismissNow = useRef(dismiss)

  useEffect(() => {
    close.current = onClose
    dismissNow.current = dismiss
  }, [onClose, dismiss])

  useEffect(() => {
    const me = Symbol('modal')
    open.push(me)
    const previous = document.activeElement as HTMLElement | null
    document.body.classList.add('locked')
    const node = dialog.current!
    // On touch screens, focusing an input would pop the keyboard; focus the dialog instead.
    const first = focusTarget.current
      ? node.querySelector<HTMLElement>(focusTarget.current)
      : window.matchMedia('(pointer: fine)').matches
        ? node.querySelector<HTMLElement>(FOCUSABLE)
        : null
    ;(first ?? node).focus()

    const onKey = (event: KeyboardEvent) => {
      if (open[open.length - 1] !== me || listOpen()) return
      if (event.key === 'Escape') {
        event.stopPropagation()
        dismissNow.current()
        return
      }
      if (event.key !== 'Tab') return
      const items = [...node.querySelectorAll<HTMLElement>(FOCUSABLE)]
      if (!items.length) return
      const firstItem = items[0]!
      const lastItem = items[items.length - 1]!
      if (event.shiftKey && document.activeElement === firstItem) {
        event.preventDefault()
        lastItem.focus()
      } else if (!event.shiftKey && document.activeElement === lastItem) {
        event.preventDefault()
        firstItem.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      open.splice(open.indexOf(me), 1)
      if (!open.length) document.body.classList.remove('locked')
      previous?.focus()
    }
  }, [])

  // Glass: springs open.
  useLayoutEffect(() => {
    if (glass)
      springFrom(
        dialog.current,
        { y: 60, scale: 0.9, opacity: 0 },
        { bounce: 0.18 },
      )
  }, [glass])

  useEffect(() => (glass ? followHeight(dialog.current) : undefined), [glass])
  useEffect(
    () => (glass ? aboveKeyboard(wrap.current, dialog.current) : undefined),
    [glass],
  )

  const pull = (event: ReactPointerEvent<HTMLDivElement>) => {
    if ((event.target as Element).closest('button, input, a')) return
    const node = dialog.current!
    const start = event.clientY
    let by = 0
    const move = (moved: PointerEvent) => {
      by = Math.max(0, moved.clientY - start)
      node.style.transform = `translateY(${by}px)`
      wakeLens()
    }
    const end = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      node.style.transform = ''
      if (by > PULL) dismissNow.current(by + 240)
      else if (by) springFrom(node, { y: by }, { bounce: 0.35 })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }

  return createPortal(
    <div className="modal-wrap" ref={wrap}>
      <div className="modal-scrim" onClick={() => dismiss()} />
      <div
        ref={dialog}
        className={glass ? `modal glass ${className}`.trim() : 'modal'}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        {glass ? (
          <>
            <Lens />
            <div className="modal-head" onPointerDown={pull}>
              <h2 id={titleId} className={header ? 'visually-hidden' : ''}>
                {title}
              </h2>
              {header}
              <button
                type="button"
                className="modal-x end"
                aria-label="Fechar"
                onClick={() => dismiss()}
              >
                <CloseIcon />
              </button>
            </div>
          </>
        ) : (
          <h2 id={titleId}>{title}</h2>
        )}
        <div className="modal-body">{children}</div>
        {actions && <div className="modal-actions">{actions}</div>}
      </div>
    </div>,
    document.body,
  )
}
