import { dueDate } from './cardDates'
import type { ISODate, Month } from './months'

interface DebitBill {
  readonly id: string
  readonly month: Month
  readonly paid: boolean
  readonly autoDebitDay?: number | null
}
interface DebitInvoice {
  readonly id: string
  readonly cardId: string
  readonly month: Month
  readonly paid: boolean
}
interface DebitCard {
  readonly id: string
  readonly dueDay?: number | null
  readonly autoDebit?: boolean
}

/**
 * Automatic debits whose day has come and that are still unpaid, each with the
 * day it was paid: bills with a day, and the invoices of cards the bank debits
 * on the due date. The day follows the invoices' rule (the owner's months are
 * paid in the next calendar month).
 */
export function autoDebitsDue(
  data: {
    readonly bills: readonly DebitBill[]
    readonly invoices: readonly DebitInvoice[]
    readonly cards: readonly DebitCard[]
    readonly dueNextMonth?: boolean
  },
  today: ISODate,
) {
  const next = data.dueNextMonth ?? false
  const days = new Map(
    data.cards.flatMap((card) =>
      card.autoDebit && card.dueDay ? [[card.id, card.dueDay] as const] : [],
    ),
  )
  const bills = data.bills.flatMap((bill) =>
    !bill.paid && bill.autoDebitDay
      ? [{ id: bill.id, on: dueDate(bill.month, bill.autoDebitDay, next) }]
      : [],
  )
  const invoices = data.invoices.flatMap((invoice) => {
    const day = days.get(invoice.cardId)
    return !invoice.paid && day
      ? [{ id: invoice.id, on: dueDate(invoice.month, day, next) }]
      : []
  })
  return {
    bills: bills.filter((item) => item.on <= today),
    invoices: invoices.filter((item) => item.on <= today),
  }
}
