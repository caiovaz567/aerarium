import type { BillRow, Finance, IncomeRow } from '../../data/finance'
import { invoicePaidBack } from '../../domain/balance'
import { cents, sumMoney, type Cents } from '../../domain/money'
import type { Month } from '../../domain/months'
import { isOwners, OTHER, whoOf, type Who } from '../../domain/people'

/** What settles a debt: money for the cards, and the Pix that came back. */
export interface Payback {
  readonly income: IncomeRow | null
  readonly bills: readonly BillRow[]
}

const billsOf = (finance: Finance, month: Month, who: Who) =>
  finance.bills.filter(
    (item) => item.month === month && !isOwners(item) && whoOf(item) === who,
  )

/** "Pai pagou tudo": all that is due in the month, cards and Pix. */
export function payAll(
  finance: Finance,
  month: Month,
  due: Cents,
  person?: { readonly id: string; readonly name: string },
): Payback {
  const bills = billsOf(finance, month, person?.id ?? OTHER).filter(
    (item) => !item.paidBackOn,
  )
  const cards = cents(due - sumMoney(bills.map((item) => item.amount)))
  return {
    income: cards > 0 ? paidIncome(finance, month, cards, person) : null,
    bills,
  }
}

/** All that came back in the month, to undo it. */
export const allBack = (
  finance: Finance,
  month: Month,
  personId: string | null = null,
) => ({
  incomes: paidBack(finance, month, personId),
  bills: billsOf(finance, month, personId ?? OTHER).filter(
    (item) => item.paidBackOn,
  ),
})

/** "Pai pagou": what is due, as an income that only settles their part. */
export function paidIncome(
  finance: Finance,
  month: Month,
  due: Cents,
  person?: { readonly id: string; readonly name: string },
): IncomeRow {
  return {
    id: crypto.randomUUID(),
    monthId: finance.months.find((item) => item.ref === month)!.id,
    month,
    description: `${person?.name ?? finance.otherPerson} pagou`,
    amount: due,
    kind: 'from_other',
    ...(person && { personId: person.id }),
    sortOrder:
      Math.max(
        0,
        ...finance.incomes
          .filter((item) => item.month === month)
          .map((item) => item.sortOrder),
      ) + 1,
  }
}

/** "Pai pagou" one card: what is left of their part of that invoice. */
export function cardPaidIncome(
  finance: Finance,
  month: Month,
  amount: Cents,
  invoice: { readonly id: string; readonly cardName: string },
  person?: { readonly id: string; readonly name: string },
): IncomeRow {
  return {
    ...paidIncome(finance, month, amount, person),
    description: `${person?.name ?? finance.otherPerson} pagou ${invoice.cardName}`,
    invoiceId: invoice.id,
  }
}

/**
 * Card by card: a person's part of an invoice is paid when what came back for
 * it covers the part. Marking brings back only what is left; unmarking gives
 * the incomes to take away.
 */
export function cardPayback(
  finance: Finance,
  month: Month,
  person?: { readonly id: string; readonly name: string },
) {
  const who = person?.id ?? null
  const invoiceOf = (cardId: string) =>
    finance.invoices.find(
      (item) => item.cardId === cardId && item.month === month,
    )
  return {
    isPaid: (cardId: string, amount: number) => {
      const invoice = invoiceOf(cardId)
      return Boolean(
        invoice &&
        amount > 0 &&
        invoicePaidBack(finance.incomes, invoice.id, who) >= amount,
      )
    },
    /** The income that settles the card, or null without an invoice. */
    pay: (cardId: string, amount: number): IncomeRow | null => {
      const invoice = invoiceOf(cardId)
      const card = finance.cards.find((item) => item.id === cardId)
      if (!invoice || !card) return null
      const left = cents(
        amount - invoicePaidBack(finance.incomes, invoice.id, who),
      )
      return cardPaidIncome(
        finance,
        month,
        left,
        { id: invoice.id, cardName: card.name },
        person,
      )
    },
    /** What was sent back for the card. */
    undo: (cardId: string): IncomeRow[] => {
      const invoice = invoiceOf(cardId)
      return finance.incomes.filter(
        (item) =>
          invoice &&
          item.kind === 'from_other' &&
          item.invoiceId === invoice.id &&
          (item.personId ?? null) === who,
      )
    },
  }
}

/** What the other person sent back this month (to undo "Pai pagou"). */
export const paidBack = (
  finance: Finance,
  month: Month,
  personId: string | null = null,
) =>
  finance.incomes.filter(
    (item) =>
      item.month === month &&
      item.kind === 'from_other' &&
      (item.personId ?? null) === personId,
  )
