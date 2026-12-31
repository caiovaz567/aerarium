import { useNavigate } from 'react-router'
import { SaveNotice } from '../../app/SaveNotice'
import { ShadeButton } from '../../app/ShadeButton'
import { Lens } from '../../glass/Lens'
import { Brand } from '../../ui/Brand'
import { GearIcon } from '../../ui/icons'

/** The top of a phone's wallet: the app, light or dark, and Ajustes. */
export function WalletTop({
  onSettings,
}: {
  /** What to do besides the usual, before going there. */
  readonly onSettings?: () => void
}) {
  const navigate = useNavigate()
  return (
    <header className="wallet-brand">
      <Brand />
      <SaveNotice />
      <ShadeButton className="glass wallet-ball">
        <Lens />
      </ShadeButton>
      <button
        type="button"
        className="glass wallet-ball"
        aria-label="Ajustes"
        onClick={() => {
          onSettings?.()
          void navigate('/config')
        }}
      >
        <Lens />
        <GearIcon />
      </button>
    </header>
  )
}
