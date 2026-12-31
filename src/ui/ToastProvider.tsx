import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useLook } from '../app/look'
import { Lens } from '../glass/Lens'
import { leave } from '../glass/spring'
import { TOAST_MS, ToastContext, type ToastAction } from './toastContext'

interface Toast {
  readonly id: number
  readonly message: string
  readonly action?: ToastAction
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null)
  const next = useRef(0)
  const box = useRef<HTMLDivElement>(null)
  const { glass } = useLook()

  const show = useCallback((message: string, action?: ToastAction) => {
    next.current += 1
    setToast({ id: next.current, message, action })
  }, [])

  useEffect(() => {
    if (!toast) return
    // Another one may take its place while this one goes away.
    const done = () => setToast((now) => (now === toast ? null : now))
    const timer = window.setTimeout(
      () => (glass ? leave(box.current, 16, done) : done()),
      toast.action ? TOAST_MS.withAction : TOAST_MS.plain,
    )
    return () => window.clearTimeout(timer)
  }, [toast, glass])

  return (
    <ToastContext value={show}>
      {children}
      {/* Always mounted so screen readers announce changes. */}
      <div className="app-toasts" role="status" aria-live="polite">
        {toast && (
          <div
            className={`app-toast${glass ? ' glass' : ''}`}
            key={toast.id}
            ref={box}
          >
            <Lens />
            <span>{toast.message}</span>
            {toast.action && (
              <button
                type="button"
                onClick={() => {
                  setToast(null)
                  toast.action!.onClick()
                }}
              >
                {toast.action.label}
              </button>
            )}
          </div>
        )}
      </div>
    </ToastContext>
  )
}
