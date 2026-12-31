import { useId, type ReactNode } from 'react'
import {
  BANKS,
  bankName,
  CASH,
  isBankKey,
  paidFromBanks,
} from '../domain/banks'
import type { Category } from '../domain/categories'
import { ME, OTHER, type Who } from '../domain/people'
import { BankLogo } from './BankLogo'
import { CardArt } from './CardArt'
import { CategoryBadge } from './CategoryBadge'
import { DateInput } from './DateInput'
import {
  BankIcon,
  CalendarIcon,
  CheckIcon,
  PersonIcon,
  RepeatIcon,
  WalletIcon,
} from './icons'

/*
 * The forms of the glass looks: what is typed in fields, and every choice in
 * one line of a single block, already filled in.
 */

/** With a picture, where one helps to find it: a bank, a category. */
type PickOption = readonly [value: string, text: string, mark?: ReactNode]
type CardLike = {
  readonly id: string
  readonly name: string
  readonly color: string | null
  readonly bank?: string | null
}

/** The block the choices sit in, one line each. */
export function PickList({ children }: { readonly children: ReactNode }) {
  return <div className="picks">{children}</div>
}

/**
 * One choice: its mark, what it is and, at the end, what is chosen. The whole
 * line opens the list.
 */
export function PickRow({
  mark,
  label,
  value,
  options,
  onChange,
}: {
  readonly mark: ReactNode
  readonly label: string
  readonly value: string
  readonly options: readonly PickOption[]
  readonly onChange: (value: string) => void
}) {
  return (
    <label className="pick">
      <i aria-hidden="true">{mark}</i>
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map(([key, text, picture]) => (
          <option key={key} value={key}>
            {picture && (
              <span className="pick-mark" aria-hidden="true">
                {picture}
              </span>
            )}
            {text}
          </option>
        ))}
      </select>
    </label>
  )
}

/** A yes or no. */
export function PickSwitch({
  mark = <CheckIcon />,
  label,
  checked,
  onChange,
}: {
  readonly mark?: ReactNode
  readonly label: string
  readonly checked: boolean
  readonly onChange: (checked: boolean) => void
}) {
  return (
    <label className="pick">
      <i aria-hidden="true">{mark}</i>
      <span>{label}</span>
      <input
        type="checkbox"
        className="toggle"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  )
}

/** A day, with the hour or without it. */
export function PickDate({
  label,
  time = false,
  ...date
}: {
  readonly label: string
  readonly time?: boolean
  readonly value: string
  readonly onChange: (value: string) => void
  /** Shown when there is no date. */
  readonly empty?: string
  readonly required?: boolean
}) {
  const id = useId()
  return (
    <div className="pick">
      <i aria-hidden="true">
        <CalendarIcon />
      </i>
      <label htmlFor={id}>{label}</label>
      <DateInput id={id} type={time ? 'datetime-local' : 'date'} {...date} />
    </div>
  )
}

/** A day of the month, 1 to 31; '' is none. */
export function PickDay({
  mark = <RepeatIcon />,
  label,
  value,
  onChange,
  none,
  say = (day) => `Todo dia ${day}`,
}: {
  readonly mark?: ReactNode
  readonly label: string
  readonly value: string
  readonly onChange: (value: string) => void
  /** What to call having no day; without it, one has to be picked. */
  readonly none?: string
  readonly say?: (day: number) => string
}) {
  return (
    <PickRow
      mark={mark}
      label={label}
      value={value}
      options={[
        ...(none || !value ? [['', none ?? 'Escolha'] as const] : []),
        ...Array.from(
          { length: 31 },
          (_, index) => [String(index + 1), say(index + 1)] as const,
        ),
      ]}
      onChange={onChange}
    />
  )
}

export function PickCard({
  label,
  cards,
  value,
  onChange,
  none,
  noneValue = '',
}: {
  readonly label: string
  readonly cards: readonly CardLike[]
  readonly value: string
  readonly onChange: (id: string) => void
  /** What it is without a card. */
  readonly none: string
  readonly noneValue?: string
}) {
  const card = cards.find((item) => item.id === value)
  return (
    <PickRow
      mark={card ? <CardArt card={card} size="xs" /> : <WalletIcon />}
      label={label}
      value={value}
      options={[
        ...cards.map((item): PickOption => [
          item.id,
          item.name,
          <CardArt card={item} size="xs" />,
        ]),
        [noneValue, none, <WalletIcon />],
      ]}
      onChange={onChange}
    />
  )
}

export function PickCategory({
  categories,
  value,
  onChange,
}: {
  readonly categories: readonly Category[]
  readonly value: string | null
  readonly onChange: (id: string | null) => void
}) {
  const badge = (category: Category | null) => (
    <CategoryBadge category={category} shape="round" />
  )
  if (!categories.length) return null
  return (
    <PickRow
      mark={badge(categories.find((item) => item.id === value) ?? null)}
      label="Categoria"
      value={value ?? ''}
      options={[
        ['', 'Sem categoria', badge(null)],
        ...categories.map((item): PickOption => [
          item.id,
          item.name,
          badge(item),
        ]),
      ]}
      onChange={(next) => onChange(next || null)}
    />
  )
}

export function PickWho({
  other,
  people = [],
  value,
  onChange,
}: {
  /** The other person's name ("Pai"), if any. */
  readonly other?: string | null | undefined
  readonly people?:
    | readonly {
        readonly id: string
        readonly name: string
        readonly gone?: boolean
      }[]
    | undefined
  readonly value: Who
  readonly onChange: (who: Who) => void
}) {
  return (
    <PickRow
      mark={<PersonIcon />}
      label="De quem"
      value={value}
      options={[
        [ME, 'Meu'],
        ...(other ? [[OTHER, other] as const] : []),
        // Whoever left the list is only offered where they already are.
        ...people
          .filter((item) => !item.gone || item.id === value)
          .map((item) => [item.id, item.name] as const),
      ]}
      onChange={(next) => onChange(next as Who)}
    />
  )
}

/** The bank a Pix or boleto came out of; the ones of the cards come first. */
export function PickPaidFrom({
  cards,
  value,
  onChange,
  bankOnly = false,
}: {
  readonly cards: readonly {
    readonly name: string
    readonly bank?: string | null
  }[]
  readonly value: string | null
  readonly onChange: (value: string | null) => void
  /** An automatic debit: it has to come out of a bank. */
  readonly bankOnly?: boolean
}) {
  const near = paidFromBanks(cards, value)
  const bank = isBankKey(value) ? value : null
  return (
    <PickRow
      mark={bank ? <BankLogo bank={bank} className="xs" /> : <WalletIcon />}
      label="Saiu de"
      value={(bankOnly ? bank : value) ?? ''}
      options={[
        ['', bankOnly ? 'Escolha o banco' : 'Não dizer', <BankIcon />],
        ...near.map((key): PickOption => [
          key,
          bankName(key),
          <BankLogo bank={key} className="xs" />,
        ]),
        ...(bankOnly ? [] : [[CASH, 'Dinheiro', <WalletIcon />] as PickOption]),
        ...BANKS.filter((item) => !near.includes(item.key)).map(
          (item): PickOption => [
            item.key,
            item.name,
            <BankLogo bank={item.key} className="xs" />,
          ],
        ),
      ]}
      onChange={(next) => onChange(next || null)}
    />
  )
}
