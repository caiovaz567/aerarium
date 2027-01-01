import type { Finance } from '../../data/finance'
import { installmentSchedule } from '../../domain/installments'
import { invoiceTotals } from '../../domain/invoices'
import { cents, sumMoney, toDecimal } from '../../domain/money'

/**
 * What the owner shows the other person (shares.data): only what was marked
 * theirs. Purchases, installments, the part of old bank invoices that is theirs
 * but not itemized, the cards they are on, the categories they use, and what
 * was paid back. Amounts as decimals, like the database. With `personId`, the
 * copy of someone in the list: only what is theirs, and no rest of invoice.
 */
export function shareData(finance: Finance, personId: string | null = null) {
  const theirs = (row: { forOther?: boolean; personId?: string | null }) =>
    personId ? row.personId === personId : row.forOther === true
  const expenses = finance.expenses.filter(theirs)
  const plans = finance.plans.filter(theirs)
  const lent = finance.bills.filter(theirs)
  const invoiceOf = new Map(finance.invoices.map((item) => [item.id, item]))

  const rests = (personId ? [] : finance.invoices).flatMap((invoice) => {
    const marked = sumMoney([
      ...expenses
        .filter((item) => item.invoiceId === invoice.id)
        .map((item) => item.amount),
      ...plans
        .filter((plan) => plan.cardId === invoice.cardId)
        .flatMap((plan) => installmentSchedule(plan, finance.payments))
        .filter((item) => item.month === invoice.month)
        .map((item) => item.amount),
    ])
    const rest = invoiceTotals(invoice, finance).otherShare - marked
    return rest > 0
      ? [
          {
            cardId: invoice.cardId,
            month: invoice.month,
            amount: toDecimal(cents(rest)),
          },
        ]
      : []
  })

  const cardIds = new Set([
    ...expenses.flatMap((item) => invoiceOf.get(item.invoiceId)?.cardId ?? []),
    ...plans.flatMap((item) => item.cardId ?? []),
    ...rests.map((item) => item.cardId),
  ])
  const categoryIds = new Set(
    [...expenses, ...plans, ...lent].flatMap((item) => item.categoryId ?? []),
  )

  return {
    // The database only takes a person's copy when it says it is theirs.
    ...(personId && { forPerson: personId }),
    // How the days of each card turn into dates.
    dueNextMonth: finance.dueNextMonth ?? false,
    cards: finance.cards
      .filter((card) => cardIds.has(card.id))
      .map((card) => ({
        id: card.id,
        name: card.name,
        color: card.color,
        bank: card.bank ?? null,
        closingDay: card.closingDay,
        dueDay: card.dueDay ?? null,
        sortOrder: card.sortOrder,
      })),
    expenses: expenses.flatMap((item) => {
      const invoice = invoiceOf.get(item.invoiceId)
      if (!invoice) return []
      return [
        {
          id: item.id,
          cardId: invoice.cardId,
          month: invoice.month,
          description: item.description,
          note: item.note ?? null,
          amount: toDecimal(item.amount),
          spentOn: item.spentOn,
          occurredAt: item.occurredAt ?? null,
          categoryId: item.categoryId ?? null,
        },
      ]
    }),
    plans: plans.map((plan) => ({
      id: plan.id,
      cardId: plan.cardId,
      description: plan.description,
      installmentAmount: toDecimal(plan.installmentAmount),
      finalAdjustment: toDecimal(plan.finalAdjustment),
      totalInstallments: plan.totalInstallments,
      firstMonth: plan.firstMonth,
      categoryId: plan.categoryId ?? null,
      occurredAt: plan.occurredAt ?? null,
    })),
    // Each Pix made for them, and whether it came back.
    lent: lent.map((bill) => ({
      id: bill.id,
      month: bill.month,
      description: bill.description,
      amount: toDecimal(bill.amount),
      occurredAt: bill.occurredAt ?? null,
      categoryId: bill.categoryId ?? null,
      paidBackOn: bill.paidBackOn ?? null,
    })),
    rests,
    categories: finance.categories
      .filter((item) => categoryIds.has(item.id))
      .map((item) => ({
        id: item.id,
        name: item.name,
        color: item.color,
        icon: item.icon,
        sortOrder: item.sortOrder,
      })),
    paidBack: finance.incomes
      .filter(
        (item) =>
          item.kind === 'from_other' && (item.personId ?? null) === personId,
      )
      .map((item) => ({
        month: item.month,
        amount: toDecimal(item.amount),
        // Marked on one card; null when it was for the whole month.
        cardId: item.invoiceId
          ? (invoiceOf.get(item.invoiceId)?.cardId ?? null)
          : null,
      })),
  }
}

/** JSON with the keys in order, to tell whether the saved copy is up to date. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value && typeof value === 'object')
    return `{${Object.keys(value)
      .sort()
      .map(
        (key) =>
          `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`,
      )
      .join(',')}}`
  return JSON.stringify(value ?? null)
}
