import { useId, useState, type CSSProperties, type FormEvent } from 'react'
import { cardSnapshot, editOps } from '../../data/editOps'
import type { Card, Finance } from '../../data/finance'
import { today, useFinanceOp } from '../../data/useFinance'
import { CARD_LOGOS, cardBank, NO_BANK } from '../../domain/banks'
import {
  autoColor,
  cardColor,
  CARD_PALETTE,
  deepColor,
} from '../../domain/cardColor'
import { BankLogo } from '../../ui/BankLogo'
import { CardArt } from '../../ui/CardArt'
import { useLook } from '../../app/look'
import { CheckField, TextField } from '../../ui/controls'
import { FormActions, FormSide } from '../../ui/FormParts'
import { BankIcon, CalendarIcon, RepeatIcon } from '../../ui/icons'
import { PickDay, PickList, PickRow, PickSwitch } from '../../ui/PickRow'
import { Modal } from '../../ui/Modal'
import { useToast } from '../../ui/toastContext'

/** The palette by name, for the list of the glass looks. */
const COLOR_NAMES: Readonly<Record<string, string>> = {
  '#3140C2': 'Azul',
  '#820AD1': 'Roxo',
  '#CC0000': 'Vermelho',
  '#EC7000': 'Laranja',
  '#F5C400': 'Amarelo',
  '#11C76F': 'Verde',
  '#009EE3': 'Azul claro',
  '#191C1F': 'Preto',
  '#6B7280': 'Cinza',
  '#D6336C': 'Rosa',
}
const Dot = ({ color }: { readonly color: string }) => (
  <span className="color-dot" style={{ background: color }} />
)

/**
 * New or edit card: preview, name, bank (logo), color, closing and due day.
 * Card photos were removed at the user's request after phase 8.
 */
export function CardModal({
  finance,
  card,
  onClose,
}: {
  readonly finance: Finance
  readonly card: Card | null
  readonly onClose: () => void
}) {
  const { glass } = useLook()
  const run = useFinanceOp()
  const toast = useToast()
  const closingId = useId()
  const dueId = useId()
  const [name, setName] = useState(card?.name ?? '')
  const [color, setColor] = useState<string | null>(card?.color ?? null)
  const [closing, setClosing] = useState(String(card?.closingDay ?? ''))
  const [due, setDue] = useState(String(card?.dueDay ?? ''))
  const [autoDebit, setAutoDebit] = useState(card?.autoDebit ?? false)
  // null: follows the name until the person picks one.
  const [bankChoice, setBankChoice] = useState(card?.bank ?? null)
  const shownBank = cardBank({ name, bank: bankChoice }) ?? NO_BANK
  const [error, setError] = useState('')

  const bank = autoColor(name)
  const swatches = [
    bank,
    ...CARD_PALETTE.filter((item) => item.toLowerCase() !== bank.toLowerCase()),
  ]
  const selected = color ?? bank

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return setError('Escreve o nome do cartão.')
    if (trimmed.length > 60) return setError('O nome pode ter até 60 letras.')
    const day = closing ? Number(closing) : null
    if (day !== null && !(day >= 1 && day <= 31))
      return setError('O dia de fechamento precisa ser de 1 a 31.')
    const dueDay = due ? Number(due) : null
    if (dueDay !== null && !(dueDay >= 1 && dueDay <= 31))
      return setError('O dia de vencimento precisa ser de 1 a 31.')
    if (autoDebit && dueDay === null)
      return setError('Pro débito automático, coloca o dia de vencimento.')
    const next: Card = {
      id: card?.id ?? crypto.randomUUID(),
      name: trimmed,
      color,
      closingDay: day,
      dueDay,
      bank: bankChoice,
      autoDebit,
      sortOrder:
        card?.sortOrder ??
        Math.max(0, ...finance.cards.map((item) => item.sortOrder)) + 1,
    }
    run(card ? editOps.updateCard(next, finance) : editOps.addCard(next))
    onClose()
    toast(card ? 'Salvo' : `${next.name} criado`)
  }

  const remove = () => {
    const snapshot = cardSnapshot(finance, card!)
    run(editOps.removeCard(snapshot))
    onClose()
    toast(`${card!.name} excluído`, {
      label: 'Desfazer',
      onClick: () => run(editOps.restoreCard(snapshot, today())),
    })
  }

  return (
    <Modal title={card ? 'Editar cartão' : 'Novo cartão'} onClose={onClose}>
      <form className="modal-form" onSubmit={submit} noValidate>
        {glass ? (
          <>
            <FormSide>
              <div
                className="bank-card big card-preview"
                style={
                  {
                    '--cc': deepColor(
                      shownBank === NO_BANK
                        ? selected
                        : cardColor({ name, color, bank: bankChoice }),
                    ),
                  } as CSSProperties
                }
                aria-hidden="true"
              >
                {shownBank !== NO_BANK && <BankLogo bank={shownBank} />}
                <span className="bank-card-name">
                  <b>{name || 'Seu cartão'}</b>
                </span>
                <small>
                  {[
                    closing && `fecha dia ${closing}`,
                    due && `vence dia ${due}`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </div>
              <TextField
                label="Nome do cartão"
                value={name}
                onChange={setName}
                placeholder="Ex.: NuBank"
              />
            </FormSide>
            <FormSide>
              <PickList>
                <PickRow
                  mark={
                    shownBank === NO_BANK ? (
                      <BankIcon />
                    ) : (
                      <BankLogo bank={shownBank} className="xs" />
                    )
                  }
                  label="Banco"
                  value={shownBank}
                  options={[
                    [NO_BANK, 'Sem logo', <BankIcon />],
                    ...CARD_LOGOS.map(
                      (item) =>
                        [
                          item.key,
                          item.name,
                          <BankLogo bank={item.key} className="xs" />,
                        ] as const,
                    ),
                  ]}
                  onChange={(next) => setBankChoice(next as typeof bankChoice)}
                />
                {shownBank === NO_BANK && (
                  <PickRow
                    mark={<Dot color={selected} />}
                    label="Cor"
                    value={selected.toUpperCase()}
                    options={swatches.map((item) => [
                      item.toUpperCase(),
                      COLOR_NAMES[item.toUpperCase()] ?? 'Cor do banco',
                      <Dot color={item} />,
                    ])}
                    onChange={(next) =>
                      setColor(
                        next === bank.toUpperCase()
                          ? null
                          : (swatches.find(
                              (item) => item.toUpperCase() === next,
                            ) ?? null),
                      )
                    }
                  />
                )}
                <PickDay
                  label="Fecha"
                  mark={<CalendarIcon />}
                  value={closing}
                  onChange={setClosing}
                  none="Não sei"
                  say={(day) => `Dia ${day}`}
                />
                <PickDay
                  label="Vence"
                  mark={<CalendarIcon />}
                  value={due}
                  onChange={setDue}
                  none="Não sei"
                  say={(day) => `Dia ${day}`}
                />
                <PickSwitch
                  mark={<RepeatIcon />}
                  label="Débito automático"
                  checked={autoDebit}
                  onChange={setAutoDebit}
                />
              </PickList>
              <p className="launch-hint">
                {autoDebit
                  ? 'No dia do vencimento, a fatura fica paga sozinha.'
                  : 'Compras no dia de fechar ou depois já vão pra fatura seguinte.'}
              </p>
            </FormSide>
          </>
        ) : (
          <>
            <div className="card-edit">
              <CardArt
                card={{ name: name || 'Seu cartão', color, bank: bankChoice }}
                size="lg"
              />
            </div>
            <TextField
              label="Nome do cartão"
              value={name}
              onChange={setName}
              placeholder="Ex.: NuBank"
            />
            <fieldset className="field">
              <legend>Banco</legend>
              <div className="bank-options">
                {CARD_LOGOS.map((item) => (
                  <label
                    className="bank-option"
                    key={item.key}
                    title={item.name}
                  >
                    <input
                      type="radio"
                      name="banco"
                      checked={shownBank === item.key}
                      onChange={() => setBankChoice(item.key)}
                      aria-label={item.name}
                    />
                    <BankLogo bank={item.key} />
                  </label>
                ))}
                <label className="bank-option none" title="Sem logo">
                  <input
                    type="radio"
                    name="banco"
                    checked={shownBank === NO_BANK}
                    onChange={() => setBankChoice(NO_BANK)}
                    aria-label="Sem logo"
                  />
                  <span>Sem logo</span>
                </label>
              </div>
            </fieldset>
            {shownBank === NO_BANK && (
              <fieldset className="field">
                <legend>Cor</legend>
                <div className="swatches">
                  {swatches.map((item, index) => (
                    <label
                      className="swatch"
                      key={item}
                      title={index === 0 ? 'Cor do banco' : item}
                    >
                      <input
                        type="radio"
                        name="cor"
                        checked={selected.toLowerCase() === item.toLowerCase()}
                        onChange={() => setColor(index === 0 ? null : item)}
                        aria-label={
                          index === 0 ? 'Cor do banco' : `Cor ${item}`
                        }
                      />
                      <i style={{ background: item }} />
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <div className="field">
              <label htmlFor={closingId}>Dia de fechamento (opcional)</label>
              <input
                id={closingId}
                inputMode="numeric"
                autoComplete="off"
                placeholder="Ex.: 5"
                value={closing}
                onChange={(event) =>
                  setClosing(event.target.value.replace(/\D/g, '').slice(0, 2))
                }
              />
              <small>
                Compras no dia do fechamento ou depois já vão pra fatura
                seguinte.
              </small>
            </div>
            <div className="field">
              <label htmlFor={dueId}>Dia de vencimento (opcional)</label>
              <input
                id={dueId}
                inputMode="numeric"
                autoComplete="off"
                placeholder="Ex.: 12"
                value={due}
                onChange={(event) =>
                  setDue(event.target.value.replace(/\D/g, '').slice(0, 2))
                }
              />
            </div>
            <CheckField
              label="Fatura em débito automático"
              hint="No dia do vencimento, a fatura fica paga sozinha."
              checked={autoDebit}
              onChange={setAutoDebit}
            />
          </>
        )}
        <p className="form-error" role="alert">
          {error}
        </p>
        <FormActions onDelete={card ? remove : undefined} onClose={onClose} />
      </form>
    </Modal>
  )
}
