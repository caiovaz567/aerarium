import { useSyncExternalStore, type CSSProperties } from 'react'
import { LOOK_EVENT, LOOKS, saveLook, useLook } from '../../app/look'
import { readTheme, saveTheme } from '../../app/theme'
import { thumbUrl } from '../../glass/lensEngine'
import { CheckField } from '../../ui/controls'
import { CheckIcon } from '../../ui/icons'

const onLook = (onChange: () => void) => {
  window.addEventListener(LOOK_EVENT, onChange)
  return () => window.removeEventListener(LOOK_EVENT, onChange)
}

/** Ajustes → Visual: how the app looks on this device. */
export function LookSection() {
  const { look, shade, glass } = useLook()
  const auto = useSyncExternalStore(onLook, readTheme) === 'system'
  return (
    <section aria-labelledby="ajustes-visual">
      <h3 id="ajustes-visual" className="settings-label">
        Visual
      </h3>
      <div className="look-list" role="group" aria-labelledby="ajustes-visual">
        {LOOKS.map((item) => (
          <button
            type="button"
            key={item.key}
            className="look-option"
            data-scene={item.key}
            aria-pressed={look === item.key}
            onClick={() => saveLook(item.key)}
          >
            {/* The home in small: the balance, the cards and Lançar. */}
            <span
              className="look-phone"
              data-shade={shade}
              style={
                {
                  '--photo':
                    item.key !== 'atual' &&
                    `url("${thumbUrl(`${item.key}-${shade}`)}")`,
                } as CSSProperties
              }
              aria-hidden="true"
            >
              <i className="look-money" />
              <i className="look-card" />
              <i className="look-card" />
              <i className="look-card" />
              <i className="look-launch" />
              {look === item.key && (
                <span className="look-check">
                  <CheckIcon />
                </span>
              )}
            </span>
            <b>{item.name}</b>
            <small className="visually-hidden">{item.detail}</small>
          </button>
        ))}
      </div>
      {/* Light or dark is a button of the home; here, only who decides it. */}
      {glass && (
        <CheckField
          label="Claro e escuro sozinho"
          hint="Muda junto com o aparelho"
          checked={auto}
          onChange={(on) => saveTheme(on ? 'system' : shade)}
        />
      )}
    </section>
  )
}
