import { sumMoney, type Cents } from './money'
import { addMonths, monthOf, type ISODate, type Month } from './months'

/** One month of what someone owes: their part, and what is still to come back. */
export interface OwedMonth {
  readonly ref: Month
  readonly owed: Cents
  readonly due: Cents
}

/** The bills of a month are paid in the first days of the next one. */
const BILL_DAYS = 10

/**
 * The month that stands out for whoever owes: today's. In the first days of a
 * month it is still the one before, while there is something of it to pay:
 * that is the bill being paid. With nothing left in it, what is late comes
 * first, then the next one with something in it.
 */
export function monthToPay(
  months: readonly OwedMonth[],
  today: ISODate,
): Month {
  const now = monthOf(today)
  const open = months.filter((item) => item.due > 0).map((item) => item.ref)
  const before = addMonths(now, -1)
  if (Number(today.slice(8)) <= BILL_DAYS && open.includes(before))
    return before
  if (open.includes(now)) return now
  return open.filter((ref) => ref < now).at(-1) ?? open[0] ?? now
}

/** Where a month of a debt stands, in two words. */
export function monthStands({ ref, due }: OwedMonth, now: Month): string {
  if (due === 0) return 'pago'
  if (ref < now) return 'ficou aberto'
  return ref === now ? 'esse mês' : 'vem aí'
}

/** Around the month that stands out: what was left behind and what is coming. */
export function owedAround(months: readonly OwedMonth[], lead: Month) {
  const open = months.filter((item) => item.due > 0)
  return {
    before: open.filter((item) => item.ref < lead),
    after: open.filter((item) => item.ref > lead),
    total: sumMoney(open.map((item) => item.due)),
  }
}
