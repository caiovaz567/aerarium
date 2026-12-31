import { useSyncState } from './syncContext'
import { useOnline } from './useOnline'

/**
 * Glass looks: beside the app's name, only while there is something to say.
 * Saved is how it always is, so it says nothing.
 */
export function SaveNotice() {
  const sync = useSyncState()
  const online = useOnline()
  const text = !online
    ? 'Sem internet'
    : sync === 'error'
      ? 'Não salvou'
      : sync === 'saving'
        ? 'Salvando…'
        : ''
  // Always there, so a screen reader hears the change.
  return (
    <span className="wallet-status" role="status">
      {text}
    </span>
  )
}
