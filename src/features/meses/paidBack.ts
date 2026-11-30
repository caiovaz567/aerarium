import type { Finance, IncomeRow } from '../../data/finance'
import type { Cents } from '../../domain/money'
import type { Month } from '../../domain/months'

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
