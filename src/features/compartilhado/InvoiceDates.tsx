import { awayText } from '../../domain/cardDates'
import type { ISODate } from '../../domain/months'
import { today } from '../../data/useFinance'
import { longDate } from '../cartao/cardView'
import type { SharedDates } from './sharedFinance'

/**
 * When a card closes and when it is due, side by side, with how long is left.
 * Once paid only the dates stay: there is nothing to count anymore.
 */
export function InvoiceDates({
  dates,
}: {
  readonly dates: SharedDates | undefined
}) {
  if (!dates?.closes && !dates?.due) return null
  const { closes, due, paid } = dates
  const now = today()
  const cell = (day: ISODate, ahead: string, gone: string) => (
    <span>
      <small>
        {day < now ? gone : ahead}
        {!paid && ` ${awayText(day, now)}`}
      </small>{' '}
      <b>{longDate(day)}</b>
    </span>
  )
  return (
    <span className="invoice-dates">
      {closes && cell(closes, 'Fecha', 'Fechou')}{' '}
      {due && cell(due, 'Vence', 'Venceu')}
    </span>
  )
}
