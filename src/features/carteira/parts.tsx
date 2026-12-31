import { useState, type CSSProperties, type ReactNode } from 'react'
import type { Card } from '../../data/finance'
import { cardColor, deepColor } from '../../domain/cardColor'
import { formatMoney, type Cents } from '../../domain/money'
import { Lens } from '../../glass/Lens'
import { CardArt } from '../../ui/CardArt'
import { CheckButton, TrashButton } from '../../ui/controls'
import { CheckIcon } from '../../ui/icons'

/** One plain line: name, a detail, the value and, when it can be paid, a circle. */
export function Line({
  mark,
  name,
  detail,
  value,
  under,
  tone = '',
  onOpen,
  check,
  onDelete,
}: {
  /** What leads the line: the day it is charged, which installment it is. */
  readonly mark?: ReactNode
  readonly name: ReactNode
  readonly detail?: ReactNode
  readonly value?: string
  /** Under the value: the card it is on (OnCard). */
  readonly under?: ReactNode
  readonly tone?: '' | 'pos' | 'accent'
  readonly onOpen?: () => void
  readonly check?: {
    readonly label: string
    readonly paid: boolean
    readonly onChange: (paid: boolean) => void
  }
  /** A computer has room to delete right on the line. */
  readonly onDelete?: (() => void) | undefined
}) {
  const text = (
    <>
      {mark && <span className="day">{mark}</span>}
      <span className="line-text">
        <b>{name}</b>
        {detail && <small>{detail}</small>}
      </span>
      {value &&
        (under ? (
          <span className="latest-end">
            <span className={`line-value ${tone}`.trim()}>{value}</span>
            {under}
          </span>
        ) : (
          <span className={`line-value ${tone}`.trim()}>{value}</span>
        ))}
    </>
  )
  return (
    <li className={`line${check?.paid ? ' paid' : ''}`} data-row>
      {onOpen ? (
        <button type="button" className="line-main" onClick={onOpen}>
          {text}
        </button>
      ) : (
        <span className="line-main">{text}</span>
      )}
      {check && (
        <CheckButton
          checked={check.paid}
          label={check.label}
          onChange={check.onChange}
        />
      )}
      {onDelete && <TrashButton label={String(name)} onClick={onDelete} />}
    </li>
  )
}

/** A part of the month as a button of glass: what it is, and how much. */
export function Tile({
  icon,
  name,
  detail,
  value,
  tone = '',
  onOpen,
}: {
  readonly icon: ReactNode
  readonly name: string
  readonly detail?: string | undefined
  readonly value: string
  readonly tone?: '' | 'pos'
  readonly onOpen: () => void
}) {
  return (
    <button type="button" className="glass wallet-tile" onClick={onOpen}>
      <Lens />
      <span className="tile-name">
        <i>{icon}</i>
        <span>{name}</span>
      </span>
      <b className={tone}>{value}</b>
      {detail && <small>{detail}</small>}
    </button>
  )
}

/** Under the balance: all that goes out in the month, and what is left to pay. */
export function MonthSays({
  balance,
  forecast,
}: {
  readonly balance: { readonly outflows: Cents; readonly unpaid: Cents }
  readonly forecast: boolean
}) {
  const { outflows, unpaid } = balance
  return (
    <div className="month-says">
      <p>
        {forecast ? 'Vai sair' : 'Saiu'} <b>{formatMoney(outflows)}</b>
      </p>
      {forecast ? (
        <p>Previsão, ainda não foi criado</p>
      ) : unpaid > 0 ? (
        <p>
          Falta pagar <b>{formatMoney(unpaid)}</b>
        </p>
      ) : (
        outflows > 0 && <p>Está tudo pago</p>
      )}
    </div>
  )
}

/** Lines under a small title; nothing without lines. */
export function Section({
  title,
  mark,
  end,
  children,
}: {
  readonly title?: string | undefined
  /** Before the title: a category's icon. */
  readonly mark?: ReactNode
  readonly end?: string | undefined
  readonly children: readonly ReactNode[]
}) {
  if (!children.length) return null
  return (
    <section className="lines" aria-label={title}>
      {title && (
        <h3>
          {mark}
          {title}
          {end && <span>{end}</span>}
        </h3>
      )}
      <ul>{children}</ul>
    </section>
  )
}

/**
 * Lines that can be paid. They open in the order given (what is left to pay
 * first) and then hold still: paying one marks it right where it is, so it
 * never leaves from under the finger.
 */
export function SteadyList({
  items,
}: {
  readonly items: readonly { readonly id: string; readonly line: ReactNode }[]
}) {
  const [order] = useState(() => items.map((item) => item.id))
  // One added meanwhile is not in the order yet: it comes on top.
  const lines = [...items].sort(
    (a, b) => order.indexOf(a.id) - order.indexOf(b.id),
  )
  return <ul>{lines.map((item) => item.line)}</ul>
}

/** A bank card: the only color on the screen. */
export function BankCard({
  card,
  amount,
  detail,
  paid = false,
  big = false,
  onOpen,
}: {
  readonly card: Card
  readonly amount: Cents
  readonly detail: string | null
  /** In the stack, a paid one steps back and says so. */
  readonly paid?: boolean
  readonly big?: boolean
  readonly onOpen?: () => void
}) {
  const tint = deepColor(cardColor(card))
  const style = { '--cc': tint } as CSSProperties
  const content = (
    <>
      <CardArt card={card} size="xs" />
      <span className="bank-card-name">
        <b>{card.name}</b>
        {detail && <small>{detail}</small>}
      </span>
      {paid && (
        <span className="card-paid" aria-hidden="true">
          <CheckIcon />
          paga
        </span>
      )}
      <strong>{formatMoney(amount)}</strong>
    </>
  )
  return onOpen ? (
    <button
      type="button"
      className={paid ? 'bank-card paid' : 'bank-card'}
      style={style}
      onClick={onOpen}
      data-row
    >
      <Lens tint={tint} />
      {content}
    </button>
  ) : (
    <div className={`bank-card${big ? ' big' : ''}`} style={style}>
      <Lens tint={tint} />
      {content}
    </div>
  )
}
