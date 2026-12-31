import { Component, useEffect, useRef, type ReactNode } from 'react'
import { useLook } from '../app/look'
import { Lens, Scenery } from '../glass/Lens'
import { followHeight } from '../glass/spring'

/** Decoration only: when it breaks, it is left out and the card still opens. */
class Extra extends Component<
  { readonly children: ReactNode },
  { readonly failed: boolean }
> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    return this.state.failed ? null : this.props.children
  }
}

/**
 * The one card of the screens outside the app: login, a new password and the
 * way out of a crash. In the glass looks, glass over the chosen picture, with
 * what goes over and under it straight on the picture.
 */
export function DoorCard({
  role,
  above,
  below,
  children,
}: {
  readonly role?: 'alert'
  readonly above?: ReactNode
  readonly below?: ReactNode
  readonly children: ReactNode
}) {
  const { glass } = useLook()
  const card = useRef<HTMLDivElement>(null)
  // Entering, a new account, a new password: it glides to each size.
  useEffect(() => (glass ? followHeight(card.current) : undefined), [glass])
  return (
    <>
      <Extra>
        <Scenery />
      </Extra>
      {above}
      <div
        className={`login-card${glass ? ' glass' : ''}`}
        role={role}
        ref={card}
      >
        <Extra>
          <Lens />
        </Extra>
        {children}
      </div>
      {below}
    </>
  )
}
