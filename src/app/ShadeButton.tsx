import type { ReactNode } from 'react'
import { MoonIcon, SunIcon } from '../ui/icons'
import { useLook } from './look'
import { saveTheme } from './theme'

/**
 * Light or dark in one tap, in the glass looks: it shows the one in use and
 * goes to the other. Following the device is a switch in Ajustes.
 */
export function ShadeButton({
  className,
  children,
}: {
  readonly className: string
  /** The glass it is made of, where it stands alone. */
  readonly children?: ReactNode
}) {
  const { shade } = useLook()
  const other = shade === 'dark' ? 'light' : 'dark'
  return (
    <button
      type="button"
      className={`shade-button ${className}`}
      aria-label={other === 'dark' ? 'Mudar pro escuro' : 'Mudar pro claro'}
      onClick={() => saveTheme(other)}
    >
      {children}
      {/* A new one each time, so it turns into place. */}
      <span key={shade}>{shade === 'dark' ? <MoonIcon /> : <SunIcon />}</span>
    </button>
  )
}
