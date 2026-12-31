import { useState, type FormEvent } from 'react'
import { useLook } from '../../app/look'
import type { Finance } from '../../data/finance'
import { settingsOps } from '../../data/settingsOps'
import { useFinanceOp } from '../../data/useFinance'
import { useBankEnabled } from '../banco/useBank'
import { ShareSettings } from '../compartilhado/ShareSettings'
import { TextField } from '../../ui/controls'
import { FormActions } from '../../ui/FormParts'
import { LayersIcon, PersonIcon } from '../../ui/icons'
import { Modal } from '../../ui/Modal'
import { RowEnd } from '../../ui/RowEnd'

function OtherName({
  name,
  onSave,
}: {
  readonly name: string
  readonly onSave: (name: string) => void
}) {
  const [draft, setDraft] = useState(name)
  return (
    <input
      className="other-name"
      aria-label="Nome de quem usa seus cartões"
      maxLength={30}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        const clean = draft.trim()
        if (clean && clean !== name) onSave(clean)
        else setDraft(name)
      }}
    />
  )
}

/** Glass looks: the name in a row like the others, changed in a dialog. */
function NameRow({
  name,
  onSave,
}: {
  readonly name: string
  readonly onSave: (name: string) => void
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(name)
  const [error, setError] = useState('')
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const clean = draft.trim()
    if (!clean) return setError('Escreve o nome.')
    if (clean !== name) onSave(clean)
    setEditing(false)
  }
  return (
    <li>
      <button
        type="button"
        className="settings-row action"
        onClick={() => {
          setDraft(name)
          setError('')
          setEditing(true)
        }}
      >
        <span className="settings-icon muted" aria-hidden="true">
          <PersonIcon />
        </span>
        <span className="settings-text">
          <b>Nome</b>
          <small>{name}</small>
        </span>
        <RowEnd word="Trocar" />
      </button>
      {editing && (
        <Modal title="Quem fica com o resto" onClose={() => setEditing(false)}>
          <form className="modal-form" onSubmit={submit} noValidate>
            <TextField
              label="Nome"
              value={draft}
              onChange={(next) => setDraft(next.slice(0, 30))}
              placeholder="Ex.: Pai"
            />
            <p className="form-error" role="alert">
              {error}
            </p>
            <FormActions onClose={() => setEditing(false)} />
          </form>
        </Modal>
      )}
    </li>
  )
}

/**
 * Who keeps the rest of the invoices, first in the list. Only the Open Finance
 * owner can turn it on, name them and share with their account.
 */
export function OtherPersonRows({ finance }: { readonly finance: Finance }) {
  const { glass } = useLook()
  const enabled = useBankEnabled()
  const run = useFinanceOp()
  const name = finance.otherPerson
  if (!enabled)
    return name ? (
      <li className="settings-row">
        <span className="settings-text">
          <b>{name}</b>
          <small>Fica com o resto das faturas.</small>
        </span>
      </li>
    ) : null
  return (
    <>
      <li className="settings-row">
        {glass && (
          <span className="settings-icon muted" aria-hidden="true">
            <LayersIcon />
          </span>
        )}
        <label className="settings-text" htmlFor="outra-pessoa">
          <b>
            {glass
              ? 'Alguém fica com o resto'
              : name
                ? 'Fica com o resto das faturas'
                : 'Alguém fica com o resto das faturas?'}
          </b>
          <small>
            {!name
              ? 'Liga pra separar o que é seu do que é de outra pessoa.'
              : finance.bankPurchases === false
                ? 'Você lança só o que é seu.'
                : `Cada compra que chega do banco você marca: sua ou de ${name}.`}
          </small>
        </label>
        {name && !glass && (
          <OtherName
            name={name}
            onSave={(next) => run(settingsOps.setOtherPerson(next))}
          />
        )}
        <input
          id="outra-pessoa"
          type="checkbox"
          className="toggle"
          aria-label="Alguém fica com o resto das faturas"
          checked={Boolean(name)}
          onChange={(event) =>
            run(settingsOps.setOtherPerson(event.target.checked ? 'Pai' : null))
          }
        />
      </li>
      {name && glass && (
        <NameRow
          name={name}
          onSave={(next) => run(settingsOps.setOtherPerson(next))}
        />
      )}
      {name && <ShareSettings other={name} />}
    </>
  )
}
