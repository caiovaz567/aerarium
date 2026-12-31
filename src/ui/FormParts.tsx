import type { ReactNode } from 'react'
import { useLook } from '../app/look'
import { ArmedButton } from './controls'

/**
 * Half of a form in the glass looks: what is typed, or what is picked. Side by
 * side on a computer, one under the other on a phone. Nothing in "Atual".
 */
export function FormSide({ children }: { readonly children: ReactNode }) {
  const { glass } = useLook()
  return glass ? <div className="form-side">{children}</div> : <>{children}</>
}

/** The buttons that end a form. In the glass looks the X already cancels. */
export function FormActions({
  onDelete,
  onClose,
  deleteWord = 'Excluir',
  word = 'Salvar',
  busy = false,
}: {
  readonly onDelete?: (() => void) | undefined
  readonly onClose: () => void
  readonly deleteWord?: string
  readonly word?: string
  readonly busy?: boolean
}) {
  const { glass } = useLook()
  return (
    <div className="modal-actions">
      {onDelete && <ArmedButton onConfirm={onDelete}>{deleteWord}</ArmedButton>}
      {!glass && (
        <>
          <span className="spacer" />
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancelar
          </button>
        </>
      )}
      <button type="submit" className="btn primary" disabled={busy}>
        {busy ? 'Salvando…' : word}
      </button>
    </div>
  )
}
