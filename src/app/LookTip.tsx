import { useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { Lens } from '../glass/Lens'
import { fold } from '../glass/spring'
import { dropLookTip, hasLookTip } from './look'

/**
 * Whoever already used the app finds it with another look: once, on top of the
 * home, it says so, and where the others are, the old one too.
 */
export function LookTip() {
  const [shown, setShown] = useState(hasLookTip)
  const block = useRef<HTMLElement>(null)
  const navigate = useNavigate()
  if (!shown) return null
  return (
    <section
      ref={block}
      className="glass wallet-pane look-tip"
      aria-label="Dica"
    >
      <Lens />
      <p>
        <b>O Aerarium está de cara nova</b>
        Não gostou? Tem outros visuais, e o antigo também.
      </p>
      <div>
        <button
          type="button"
          className="btn ghost"
          onClick={() => {
            dropLookTip()
            void navigate('/config')
          }}
        >
          Ver visuais
        </button>
        <button
          type="button"
          className="btn primary"
          onClick={() => {
            dropLookTip()
            fold(block.current, () => setShown(false))
          }}
        >
          Entendi
        </button>
      </div>
    </section>
  )
}
