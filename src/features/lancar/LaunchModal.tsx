import { isBankKey, paidFromName } from '../../domain/banks'
import { PaidFromField } from '../../ui/PaidFromField'
import { useId, useState, type FormEvent } from 'react'
import type { Finance } from '../../data/finance'
import { today as todayDate, useFinanceOp } from '../../data/useFinance'
import { monthLabel, monthOf, type Month } from '../../domain/months'
import { ME, whoFields, type Who } from '../../domain/people'
import { CardArt } from '../../ui/CardArt'
import { CheckField, WhoField } from '../../ui/controls'
import { Modal } from '../../ui/Modal'
import { useToast } from '../../ui/toastContext'
import { readMoney } from '../meses/forms'
import { categoryHistory } from '../../data/categoryOps'
import { suggestCategory } from '../../domain/categories'
import { maskMoneyInput } from '../../domain/money'
import { CategoryPicker } from '../../ui/CategoryPicker'
import { WalletIcon } from '../../ui/icons'
import { WhenField } from '../../ui/WhenField'
import { instantToSaoPaulo, saoPauloToInstant } from '../../domain/timeline'
import {
  buildLaunch,
  installmentPreview,
  launchCards,
  launchMonths,
  NO_CARD,
  suggestMonth,
  type LaunchKind,
} from './launch'

const KINDS: readonly [LaunchKind, string][] = [
  ['gasto', 'Gasto'],
  ['parcelado', 'Parcelado'],
  ['entrada', 'Entrada'],
  ['debito', 'Débito auto'],
]
const EXAMPLE: Record<LaunchKind, string> = {
  gasto: 'Ex.: Uber',
  parcelado: 'Ex.: Notebook',
  entrada: 'Ex.: Freela, reembolso',
  debito: 'Ex.: Seguro, academia',
}

const FROM_KEY = 'aerarium.lancar.saiuDe'

/** The last "Saiu de" chosen, while it is still a known one. */
function rememberedFrom() {
  try {
    const saved = localStorage.getItem(FROM_KEY)
    return paidFromName(saved) ? saved : null
  } catch {
    return null /* private mode */
  }
}

export function LaunchModal({
  finance,
  openMonth,
  onClose,
}: {
  readonly finance: Finance
  /** Month open in Meses, if any. */
  readonly openMonth: Month | null
  readonly onClose: () => void
}) {
  const run = useFinanceOp()
  const toast = useToast()
  const day = todayDate()
  const [kind, setKind] = useState<LaunchKind>('gasto')
  const [value, setValue] = useState('')
  const [count, setCount] = useState('')
  const [description, setDescription] = useState('')
  // Opens on the card used the most (launchCards puts it first).
  const [where, setWhere] = useState(
    () => launchCards(finance)[0]?.id ?? NO_CARD,
  )
  const [paid, setPaid] = useState(true)
  const [who, setWho] = useState<Who>(ME)
  const [paidFrom, setPaidFrom] = useState(rememberedFrom)
  // Follows the card's closing day until the person picks a month themselves.
  const [pickedMonth, setPickedMonth] = useState<Month | null>(null)
  // Follows the suggestion from the description until the person picks one.
  const [pickedCategory, setPickedCategory] = useState<{
    readonly id: string | null
  } | null>(null)
  // When it happened; now, unless the person changes it.
  const [when, setWhen] = useState(() => instantToSaoPaulo(new Date()))
  // Débito: the day it is paid every month (today's, unless changed).
  const [debitDay, setDebitDay] = useState(() => String(Number(day.slice(8))))
  const [error, setError] = useState('')
  const ids = { count: useId(), text: useId(), month: useId(), day: useId() }

  const cards = launchCards(finance)
  const card = cards.find((item) => item.id === where) ?? null
  const usesCard = kind !== 'entrada' && kind !== 'debito'
  const debit = kind === 'debito'
  const suggested = suggestMonth(finance, {
    openMonth,
    card: usesCard ? card : null,
    today: day,
  })
  const target = pickedMonth ?? suggested
  // Card purchases and plans can be someone else's (a Pix bill cannot).
  const canMarkOther =
    Boolean(
      finance.otherPerson || finance.people?.some((item) => !item.gone),
    ) &&
    usesCard &&
    (where !== NO_CARD || kind === 'parcelado')
  const categoryId = pickedCategory
    ? pickedCategory.id
    : suggestCategory(description, finance.categories, categoryHistory(finance))
  const months = launchMonths(finance, monthOf(day), target)
  const existing = new Set(finance.months.map((item) => item.ref))
  const typed = (() => {
    const read = value.trim() ? readMoney(value) : null
    return read && 'amount' in read ? read.amount : null
  })()

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const read = readMoney(value)
    if ('error' in read || read.amount <= 0)
      return setError('Coloca o valor. Exemplo: 12,50')
    const installments = Number(count)
    if (
      kind === 'parcelado' &&
      !(
        Number.isInteger(installments) &&
        installments >= 2 &&
        installments <= 120
      )
    )
      return setError('Em quantas vezes? Coloca um número de 2 a 120.')
    if (!target) return setError('Crie um mês primeiro, na aba Meses.')
    const autoDebitDay = Number(debitDay)
    if (debit && !isBankKey(paidFrom))
      return setError('Escolhe de qual banco sai o débito.')
    if (debit && !(autoDebitDay >= 1 && autoDebitDay <= 31))
      return setError('O dia do débito precisa ser de 1 a 31.')
    let occurredAt: string | null = null
    if (kind === 'gasto')
      try {
        occurredAt = saoPauloToInstant(when)
      } catch {
        return setError('Escolhe a data e a hora.')
      }
    let launch
    try {
      launch = buildLaunch(finance, {
        kind,
        amount: read.amount,
        installments,
        description,
        where: usesCard ? where : NO_CARD,
        paid,
        month: target,
        today: day,
        categoryId: usesCard || debit ? categoryId : null,
        occurredAt,
        ...whoFields(canMarkOther ? who : ME),
        paidFrom:
          debit || (kind === 'gasto' && where === NO_CARD) ? paidFrom : null,
        autoDebitDay: debit ? autoDebitDay : null,
      })
    } catch (reason) {
      return setError((reason as Error).message)
    }
    if (debit || (kind === 'gasto' && where === NO_CARD))
      try {
        localStorage.setItem(FROM_KEY, paidFrom ?? '')
      } catch {
        /* private mode: not remembered */
      }
    run(launch.op)
    onClose()
    toast(launch.message, {
      label: 'Desfazer',
      onClick: () => run(launch.undo),
    })
  }

  return (
    <Modal title="Lançar" onClose={onClose} initialFocus="#lancar-valor">
      <form className="launch" onSubmit={submit} noValidate>
        <div className="segmented" role="group" aria-label="Tipo">
          {KINDS.map(([key, label]) => (
            <button
              type="button"
              key={key}
              aria-pressed={kind === key}
              onClick={() => {
                setKind(key)
                setError('')
                document.getElementById('lancar-valor')?.focus()
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="field launch-value">
          <label htmlFor="lancar-valor">
            {kind === 'parcelado' ? 'Valor total da compra' : 'Valor'}
          </label>
          <div className="money-input">
            <span aria-hidden="true">R$</span>
            <input
              id="lancar-valor"
              inputMode="numeric"
              autoComplete="off"
              placeholder="0,00"
              value={value}
              onChange={(event) => setValue(maskMoneyInput(event.target.value))}
            />
          </div>
        </div>

        {kind === 'parcelado' && (
          <div className="field">
            <label htmlFor={ids.count}>Em quantas vezes</label>
            <input
              id={ids.count}
              inputMode="numeric"
              autoComplete="off"
              placeholder="Ex.: 10"
              value={count}
              onChange={(event) =>
                setCount(event.target.value.replace(/\D/g, ''))
              }
            />
            <small className="launch-preview" aria-live="polite">
              {target &&
                installmentPreview(typed, Number(count), target, monthOf(day))}
            </small>
          </div>
        )}

        <div className="field">
          <label htmlFor={ids.text}>Descrição</label>
          <input
            id={ids.text}
            autoComplete="off"
            placeholder={EXAMPLE[kind]}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </div>

        {usesCard && (
          <fieldset className="field where">
            <legend>Onde</legend>
            <div className="where-grid">
              {cards.map((item) => (
                <label className="where-option" key={item.id}>
                  <input
                    type="radio"
                    name="onde"
                    value={item.id}
                    checked={where === item.id}
                    onChange={() => setWhere(item.id)}
                  />
                  <span>
                    <CardArt card={item} size="xs" />
                    <b>{item.name}</b>
                  </span>
                </label>
              ))}
              <label className="where-option">
                <input
                  type="radio"
                  name="onde"
                  value={NO_CARD}
                  checked={where === NO_CARD}
                  onChange={() => setWhere(NO_CARD)}
                />
                <span>
                  <i className="wallet">
                    <WalletIcon />
                  </i>
                  <b>Pix, boleto ou dinheiro</b>
                </span>
              </label>
            </div>
            {cards.length < finance.cards.length && (
              <small>
                Os cartões ligados ao banco não aparecem aqui: as compras deles
                chegam sozinhas no dia seguinte.
              </small>
            )}
          </fieldset>
        )}

        {canMarkOther && (
          <WhoField
            other={finance.otherPerson}
            people={finance.people}
            value={who}
            onChange={setWho}
          />
        )}

        {(usesCard || debit) && finance.categories.length > 0 && (
          <CategoryPicker
            categories={finance.categories}
            value={categoryId}
            onChange={(id) => setPickedCategory({ id })}
            name="lancar-categoria"
          />
        )}

        {debit && (
          <div className="field">
            <label htmlFor={ids.day}>Dia do débito</label>
            <input
              id={ids.day}
              inputMode="numeric"
              autoComplete="off"
              placeholder="Ex.: 10"
              value={debitDay}
              onChange={(event) =>
                setDebitDay(event.target.value.replace(/\D/g, '').slice(0, 2))
              }
            />
            <small>Todo mês, nesse dia, fica paga sozinha.</small>
          </div>
        )}

        {(debit || (kind === 'gasto' && where === NO_CARD)) && (
          <PaidFromField
            cards={finance.cards}
            value={paidFrom}
            onChange={setPaidFrom}
            label={debit ? 'Sai de qual banco' : undefined}
          />
        )}

        {kind === 'gasto' && where === NO_CARD && (
          <CheckField
            label="Já paguei"
            hint="Desmarca se for uma conta que você ainda vai pagar."
            checked={paid}
            onChange={setPaid}
          />
        )}

        {kind === 'gasto' && <WhenField value={when} onChange={setWhen} />}

        {target && (
          <div className="field">
            <label htmlFor={ids.month}>
              {kind === 'parcelado' ? 'Primeira parcela em' : 'Entra em'}
            </label>
            <select
              id={ids.month}
              value={target}
              onChange={(event) => setPickedMonth(event.target.value as Month)}
            >
              {months.map((ref) => (
                <option key={ref} value={ref}>
                  {monthLabel(ref)}
                  {kind === 'parcelado' || existing.has(ref) ? '' : ' (novo)'}
                </option>
              ))}
            </select>
          </div>
        )}

        <p className="form-error" role="alert">
          {error}
        </p>
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="btn primary">
            Lançar
          </button>
        </div>
      </form>
    </Modal>
  )
}
