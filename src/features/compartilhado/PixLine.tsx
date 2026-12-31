import type { SharedView } from '../../data/shared'
import { BANKS, bankName } from '../../domain/banks'
import { pixKeyKind, pixKeyText, pixKeyValue } from '../../domain/pix'
import { BankLogo } from '../../ui/BankLogo'
import { useToast } from '../../ui/toastContext'

/** The owner's Pix key, its bank, and a button that copies it. */
export function PixLine({ view }: { readonly view: SharedView }) {
  const toast = useToast()
  const key = view.pixKey
  if (!key) return null
  const bank = BANKS.find((item) => item.key === view.pixBank)?.key ?? null
  const copy = () => {
    const value = pixKeyValue(key)
    void (navigator.clipboard?.writeText(value) ?? Promise.reject())
      .then(() => toast('Chave Pix copiada'))
      .catch(() => toast(`Chave Pix: ${value}`))
  }
  return (
    <li className="line" data-pix>
      {bank && <BankLogo bank={bank} className="shared-bank" />}
      <span className="line-main">
        <span className="line-text">
          <b>{pixKeyText(key)}</b>
          <small>
            {[pixKeyKind(key), bank && bankName(bank)]
              .filter(Boolean)
              .join(', ')}
          </small>
        </span>
      </span>
      <button
        type="button"
        className="row-button go"
        aria-label="Copiar chave Pix"
        onClick={copy}
      >
        Copiar
      </button>
    </li>
  )
}
