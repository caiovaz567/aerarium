import type { CSSProperties, ReactNode } from 'react'
import { today } from '../../data/useFinance'
import { awayText } from '../../domain/cardDates'
import { formatMoney, type Cents } from '../../domain/money'
import type { ISODate } from '../../domain/months'
import { Lens } from '../../glass/Lens'
import { longDate } from '../cartao/cardView'

/**
 * One card still to pay, in its color: how much, the day it is due and how
 * long is left. The owner opens it and marks it; who owes only reads it.
 */
export function DueCard({
  name,
  tint,
  mark,
  total,
  due,
  says,
  onOpen,
  check,
}: {
  readonly name: string
  readonly tint: string
  /** Its picture. */
  readonly mark: ReactNode
  readonly total: Cents
  readonly due: ISODate | null
  /** In place of how long is left. */
  readonly says?: string | undefined
  readonly onOpen?: () => void
  readonly check?: ReactNode
}) {
  const now = today()
  const left = due && `${due < now ? 'venceu' : 'vence'} ${awayText(due, now)}`
  const detail = says ?? left
  const face = (
    <>
      {mark}
      <span className="bank-card-name">
        <b>{name}</b>
        {detail && <small>{detail}</small>}
      </span>
      <span className="person-end">
        <strong>{formatMoney(total)}</strong>
        {due && <small>{longDate(due)}</small>}
      </span>
    </>
  )
  return (
    <div
      className="bank-card person"
      style={{ '--cc': tint } as CSSProperties}
      role="listitem"
    >
      <Lens tint={tint} />
      {onOpen ? (
        <button type="button" onClick={onOpen}>
          {face}
        </button>
      ) : (
        <span className="due-face">{face}</span>
      )}
      {check}
    </div>
  )
}
