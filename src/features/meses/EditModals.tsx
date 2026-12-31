import { PaidFromField } from '../../ui/PaidFromField'
import { useId, useState, type FormEvent, type ReactNode } from 'react'
import type { BillRow, ExpenseRow, IncomeRow } from '../../data/finance'
import type { Category } from '../../domain/categories'
import { formatMoneyInput, type Cents } from '../../domain/money'
import { useLook } from '../../app/look'
import { FormActions, FormSide } from '../../ui/FormParts'
import { FileIcon } from '../../ui/icons'
import {
  PickCategory,
  PickDate,
  PickDay,
  PickList,
  PickPaidFrom,
  PickRow,
  PickSwitch,
  PickWho,
} from '../../ui/PickRow'
import { CheckField, MoneyField, TextField, WhoField } from '../../ui/controls'
import { CategoryPicker } from '../../ui/CategoryPicker'
import { WhenField } from '../../ui/WhenField'
import { instantToSaoPaulo, saoPauloToInstant } from '../../domain/timeline'
import { dayMonth, monthLabel, type Month } from '../../domain/months'
import { ME, whoFields, whoOf, type Who } from '../../domain/people'
import { Modal } from '../../ui/Modal'
import { readMoney } from './forms'

function FormModal({
  title,
  error,
  onClose,
  onSubmit,
  onDelete,
  children,
}: {
  readonly title: string
  readonly error: string
  readonly onClose: () => void
  readonly onSubmit: () => void
  readonly onDelete?: () => void
  readonly children: ReactNode
}) {
  const submit = (event: FormEvent) => {
    event.preventDefault()
    onSubmit()
  }
  return (
    <Modal title={title} onClose={onClose}>
      <form className="modal-form" onSubmit={submit} noValidate>
        {children}
        <p className="form-error" role="alert">
          {error}
        </p>
        <FormActions onDelete={onDelete} onClose={onClose} />
      </form>
    </Modal>
  )
}

export function IncomeModal({
  income,
  onClose,
  onSave,
  onDelete,
}: {
  readonly income: IncomeRow
  readonly onClose: () => void
  readonly onSave: (changes: { description: string; amount: Cents }) => void
  readonly onDelete: () => void
}) {
  const [description, setDescription] = useState(income.description)
  const [value, setValue] = useState(formatMoneyInput(income.amount))
  const [error, setError] = useState('')
  const carryover = income.kind === 'carryover'
  return (
    <FormModal
      title="Editar entrada"
      error={error}
      onClose={onClose}
      onDelete={onDelete}
      onSubmit={() => {
        if (!description.trim()) return setError('Escreve uma descrição.')
        const read = readMoney(value, carryover)
        if ('error' in read) return setError(read.error)
        onSave({ description: description.trim(), amount: read.amount })
      }}
    >
      <TextField
        label="Descrição"
        value={description}
        onChange={setDescription}
        placeholder="Ex.: Salário"
      />
      <MoneyField
        label="Valor (R$)"
        value={value}
        onChange={setValue}
        allowNegative={carryover}
        hint={
          carryover
            ? 'Pode ser negativo, quando o mês fechou no vermelho.'
            : undefined
        }
      />
    </FormModal>
  )
}

export function BillModal({
  bill,
  cards,
  categories,
  otherPerson,
  people,
  onClose,
  onSave,
  onDelete,
}: {
  readonly bill: BillRow
  readonly categories: readonly Category[]
  /** Who a Pix may have been made for; nobody, without them. */
  readonly otherPerson?: string | null | undefined
  readonly people?:
    readonly { readonly id: string; readonly name: string }[] | undefined
  readonly onClose: () => void
  readonly onSave: (changes: {
    description: string
    amount: Cents
    paid: boolean
    categoryId: string | null
    occurredAt: string | null
    paidFrom: string | null
    autoDebitDay: number | null
    forOther?: boolean
    personId?: string | null
  }) => void
  readonly onDelete: () => void
  /** For "Saiu de": the banks of these cards come first. */
  readonly cards: readonly {
    readonly name: string
    readonly bank?: string | null
  }[]
}) {
  const [description, setDescription] = useState(bill.description)
  const [paidFrom, setPaidFrom] = useState(bill.paidFrom ?? null)
  const [when, setWhen] = useState(
    bill.occurredAt ? instantToSaoPaulo(bill.occurredAt) : '',
  )
  const [value, setValue] = useState(formatMoneyInput(bill.amount))
  const [paid, setPaid] = useState(bill.paid)
  const [categoryId, setCategoryId] = useState(bill.categoryId ?? null)
  const [who, setWho] = useState<Who>(whoOf(bill))
  const [auto, setAuto] = useState(Boolean(bill.autoDebitDay))
  const [autoDay, setAutoDay] = useState(String(bill.autoDebitDay ?? ''))
  const autoDayId = useId()
  const { glass } = useLook()
  const [error, setError] = useState('')
  return (
    <FormModal
      title="Editar conta"
      error={error}
      onClose={onClose}
      onDelete={onDelete}
      onSubmit={() => {
        if (!description.trim()) return setError('Escreve uma descrição.')
        const read = readMoney(value)
        if ('error' in read) return setError(read.error)
        const day = Number(autoDay)
        if (auto && !(day >= 1 && day <= 31))
          return setError('O dia do débito precisa ser de 1 a 31.')
        let occurredAt: string | null = null
        if (when)
          try {
            occurredAt = saoPauloToInstant(when)
          } catch {
            return setError('Escolhe a data e a hora.')
          }
        onSave({
          description: description.trim(),
          amount: read.amount,
          paid,
          categoryId,
          occurredAt,
          paidFrom,
          autoDebitDay: auto && who === ME ? day : null,
          ...whoFields(who),
        })
      }}
    >
      <FormSide>
        <TextField
          label="Descrição"
          value={description}
          onChange={setDescription}
          placeholder="Ex.: Conta de luz"
        />
        <MoneyField label="Valor (R$)" value={value} onChange={setValue} />
      </FormSide>
      {glass ? (
        <FormSide>
          <PickList>
            <PickSwitch label="Já paguei" checked={paid} onChange={setPaid} />
            <PickPaidFrom
              cards={cards}
              value={paidFrom}
              onChange={setPaidFrom}
            />
            <PickCategory
              categories={categories}
              value={categoryId}
              onChange={setCategoryId}
            />
            {Boolean(otherPerson || people?.length) && (
              <PickWho
                other={otherPerson}
                people={people}
                value={who}
                onChange={setWho}
              />
            )}
            <PickDate label="Quando" time value={when} onChange={setWhen} />
            {who === ME && (
              <PickDay
                label="Débito automático"
                value={auto ? autoDay : ''}
                none="Não"
                onChange={(next) => {
                  setAuto(next !== '')
                  setAutoDay(next)
                }}
              />
            )}
          </PickList>
          {auto && (
            <p className="launch-hint">Fica paga sozinha no dia, todo mês.</p>
          )}
        </FormSide>
      ) : (
        <>
          <CheckField label="Já paguei" checked={paid} onChange={setPaid} />
          <PaidFromField
            cards={cards}
            value={paidFrom}
            onChange={setPaidFrom}
          />
          <CheckField
            label="Débito automático"
            hint="Fica paga sozinha no dia, todo mês."
            checked={auto}
            onChange={setAuto}
          />
          {auto && (
            <div className="field">
              <label htmlFor={autoDayId}>Dia do débito</label>
              <input
                id={autoDayId}
                inputMode="numeric"
                autoComplete="off"
                placeholder="Ex.: 10"
                value={autoDay}
                onChange={(event) =>
                  setAutoDay(event.target.value.replace(/\D/g, '').slice(0, 2))
                }
              />
            </div>
          )}
          <WhenField
            label="Quando (opcional)"
            value={when}
            onChange={setWhen}
          />
          <CategoryPicker
            categories={categories}
            value={categoryId}
            onChange={setCategoryId}
          />
        </>
      )}
    </FormModal>
  )
}

/** A launched card expense: description, value and category. */
export function ExpenseModal({
  expense,
  categories,
  otherPerson = null,
  people,
  month,
  months = [],
  onClose,
  onSave,
  onDelete,
}: {
  readonly expense: ExpenseRow
  readonly categories: readonly Category[]
  /** The invoice month it is in, and the ones it can go to (expenseMonths). */
  readonly month?: Month
  readonly months?: readonly Month[]
  /** Who else uses the cards, if anyone. */
  readonly otherPerson?: string | null
  readonly people?: readonly { readonly id: string; readonly name: string }[]
  readonly onClose: () => void
  readonly onSave: (changes: {
    description: string
    amount: Cents
    categoryId: string | null
    occurredAt: string | null
    note?: string | null
    forOther?: boolean
    personId?: string | null
    /** Only when the person picked another invoice month. */
    month?: Month
  }) => void
  readonly onDelete: () => void
}) {
  const { glass } = useLook()
  const [who, setWho] = useState<Who>(whoOf(expense))
  const showWho = Boolean(otherPerson || people?.length)
  const [invoiceMonth, setInvoiceMonth] = useState(month)
  const monthId = useId()
  // A purchase from the bank keeps the bank's name; the person adds a note.
  const fromBank = Boolean(expense.externalId)
  const [description, setDescription] = useState(expense.description)
  const [note, setNote] = useState(expense.note ?? '')
  const [when, setWhen] = useState(
    expense.occurredAt ? instantToSaoPaulo(expense.occurredAt) : '',
  )
  const [value, setValue] = useState(formatMoneyInput(expense.amount))
  const [categoryId, setCategoryId] = useState(expense.categoryId ?? null)
  const [error, setError] = useState('')
  return (
    <FormModal
      title="Editar gasto"
      error={error}
      onClose={onClose}
      onDelete={onDelete}
      onSubmit={() => {
        if (!description.trim()) return setError('Escreve uma descrição.')
        const read = readMoney(value)
        if ('error' in read) return setError(read.error)
        if (read.amount <= 0)
          return setError('O valor precisa ser maior que zero.')
        let occurredAt: string | null = null
        if (when)
          try {
            occurredAt = saoPauloToInstant(when)
          } catch {
            return setError('Escolhe a data e a hora.')
          }
        onSave({
          description: fromBank ? expense.description : description.trim(),
          amount: read.amount,
          categoryId,
          occurredAt,
          ...(fromBank && { note: note.trim().slice(0, 200) || null }),
          ...(showWho && whoFields(who)),
          ...(invoiceMonth !== month && { month: invoiceMonth }),
        })
      }}
    >
      <FormSide>
        {fromBank ? (
          <>
            <div className="field">
              <span>Nome no banco</span>
              <p className="bank-name">{expense.description}</p>
            </div>
            <TextField
              label="Descrição (opcional)"
              value={note}
              onChange={setNote}
              placeholder="Ex.: presente da Ana"
            />
          </>
        ) : (
          <TextField
            label="Descrição"
            value={description}
            onChange={setDescription}
            placeholder="Ex.: Uber"
          />
        )}
        {!glass && showWho && (
          <WhoField
            other={otherPerson}
            people={people}
            value={who}
            onChange={setWho}
          />
        )}
        <MoneyField label="Valor (R$)" value={value} onChange={setValue} />
      </FormSide>
      {glass ? (
        <FormSide>
          <PickList>
            <PickCategory
              categories={categories}
              value={categoryId}
              onChange={setCategoryId}
            />
            {showWho && (
              <PickWho
                other={otherPerson}
                people={people}
                value={who}
                onChange={setWho}
              />
            )}
            <PickDate
              label="Quando"
              time
              value={when}
              onChange={setWhen}
              empty={`${dayMonth(expense.spentOn)}, sem hora`}
            />
            {months.length > 1 && (
              <PickRow
                mark={<FileIcon />}
                label="Fatura"
                value={invoiceMonth ?? ''}
                options={months.map((ref) => [ref, monthLabel(ref)])}
                onChange={(next) => setInvoiceMonth(next as Month)}
              />
            )}
          </PickList>
        </FormSide>
      ) : (
        <>
          <WhenField
            label="Quando (opcional)"
            value={when}
            onChange={setWhen}
            hint={
              when
                ? undefined
                : `Sem hora; o dia é ${dayMonth(expense.spentOn)}.`
            }
          />
          {months.length > 1 && (
            <div className="field">
              <label htmlFor={monthId}>Fatura</label>
              <select
                id={monthId}
                value={invoiceMonth}
                onChange={(event) =>
                  setInvoiceMonth(event.target.value as Month)
                }
              >
                {months.map((ref) => (
                  <option key={ref} value={ref}>
                    {monthLabel(ref)}
                  </option>
                ))}
              </select>
              <small>Troca se a compra caiu na fatura do mês errado.</small>
            </div>
          )}
          <CategoryPicker
            categories={categories}
            value={categoryId}
            onChange={setCategoryId}
          />
        </>
      )}
    </FormModal>
  )
}
