import { useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { savePix, type ShareRow } from '../../data/shared'
import { useUserId } from '../../data/useFinance'
import { mySharesKey, useMyShares } from '../../data/useShared'
import { BANKS } from '../../domain/banks'
import { pixKeyText, sharedPix, type SharedPix } from '../../domain/pix'
import { BankLogo } from '../../ui/BankLogo'
import { TextField } from '../../ui/controls'
import { FormActions } from '../../ui/FormParts'
import { BankIcon, KeyIcon } from '../../ui/icons'
import { Modal } from '../../ui/Modal'
import { PickList, PickRow } from '../../ui/PickRow'
import { RowEnd } from '../../ui/RowEnd'
import { useToast } from '../../ui/toastContext'

function PixModal({
  current,
  onClose,
}: {
  readonly current: SharedPix
  readonly onClose: () => void
}) {
  const userId = useUserId()
  const client = useQueryClient()
  const toast = useToast()
  const [key, setKey] = useState(current.pixKey ?? '')
  const [bank, setBank] = useState(current.pixBank ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const save = async (pix: SharedPix, done: string) => {
    setBusy(true)
    setError('')
    try {
      await savePix(userId, pix)
      client.setQueryData<ShareRow[]>(mySharesKey(userId), (rows) =>
        rows?.map((row) => ({ ...row, ...pix })),
      )
      toast(done)
      onClose()
    } catch {
      setError('Não consegui salvar. Confere a internet e tenta de novo.')
      setBusy(false)
    }
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!key.trim()) return setError('Escreve a sua chave Pix.')
    void save({ pixKey: key.trim(), pixBank: bank || null }, 'Chave Pix salva')
  }

  return (
    <Modal title="Sua chave Pix" onClose={onClose}>
      <form className="modal-form" onSubmit={submit} noValidate>
        <TextField
          label="Chave"
          value={key}
          onChange={(next) => setKey(next.slice(0, 140))}
          placeholder="CPF, e-mail, celular ou aleatória"
        />
        <PickList>
          <PickRow
            mark={<BankIcon />}
            label="Banco"
            value={bank}
            options={[
              ['', 'Nenhum'],
              ...BANKS.map(
                (item) =>
                  [
                    item.key,
                    item.name,
                    <BankLogo key={item.key} bank={item.key} />,
                  ] as const,
              ),
            ]}
            onChange={setBank}
          />
        </PickList>
        <p className="launch-hint">
          Todo mundo que vê a parte dele na própria conta pode copiar.
        </p>
        <p className="form-error" role="alert">
          {error}
        </p>
        <FormActions
          onDelete={
            current.pixKey
              ? () =>
                  void save(
                    { pixKey: null, pixBank: null },
                    'Chave Pix apagada',
                  )
              : undefined
          }
          busy={busy}
          onClose={onClose}
        />
      </form>
    </Modal>
  )
}

/**
 * Glass looks: the owner's Pix key, typed once and shown to everyone who sees
 * their part of the cards. Nothing until somebody does: the key is kept in
 * what is shared with them.
 */
export function PixRow() {
  const shares = useMyShares()
  const [editing, setEditing] = useState(false)
  if (!shares.data?.length) return null
  const pix = sharedPix(shares.data)
  return (
    <li>
      <button
        type="button"
        className="settings-row action"
        onClick={() => setEditing(true)}
      >
        <span className="settings-icon muted" aria-hidden="true">
          <KeyIcon />
        </span>
        <span className="settings-text">
          <b>Sua chave Pix</b>
          <small>
            {pix.pixKey
              ? pixKeyText(pix.pixKey)
              : 'Pra quem usa seus cartões copiar e te pagar'}
          </small>
        </span>
        <RowEnd word={pix.pixKey ? 'Trocar' : 'Colocar'} />
      </button>
      {editing && <PixModal current={pix} onClose={() => setEditing(false)} />}
    </li>
  )
}
