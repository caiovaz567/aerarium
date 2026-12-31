import type { ExpenseRow, Finance } from '../../data/finance'
import { today } from '../../data/useFinance'
import type { OutflowItem } from '../../domain/categories'
import { whenLabel } from '../../domain/timeline'

/** How long a purchase that came from the bank shows "novo". */
const FRESH_MS = 3 * 24 * 60 * 60 * 1000

/** A purchase that came from the bank in the last few days. */
export function isFreshFromBank(
  expense: Pick<ExpenseRow, 'externalId' | 'createdAt'> | undefined,
  now = Date.now(),
) {
  return Boolean(
    expense?.externalId &&
    expense.createdAt &&
    now - Date.parse(expense.createdAt) < FRESH_MS,
  )
}

/**
 * What each piece is called in the list, and where it comes from. `kind` is
 * the same without the card, for where the card is shown by its logo.
 */
export function describeOutflow(finance: Finance, item: OutflowItem) {
  const card = finance.cards.find((row) => row.id === item.cardId)
  const onCard = card ? card.name : 'Fora do cartão'
  switch (item.source) {
    case 'bill': {
      const bill = finance.bills.find((row) => row.id === item.id)
      return {
        title: bill?.description ?? 'Conta',
        detail: 'Conta',
        kind: 'conta',
      }
    }
    case 'expense': {
      const expense = finance.expenses.find((row) => row.id === item.id)
      return {
        title: expense?.description ?? 'Gasto',
        detail: onCard,
        kind: null,
        fresh: isFreshFromBank(expense),
        note: expense?.note ?? null,
      }
    }
    case 'installment': {
      const plan = finance.plans.find((row) => row.id === item.id)
      return {
        title: plan?.description ?? 'Parcela',
        detail: `parcela ${item.number}/${plan?.totalInstallments} · ${onCard}`,
        kind: [
          // On its own day, the day is already there.
          !('day' in item) && whenLabel(null, plan?.occurredAt, today()),
          `parcela ${item.number}/${plan?.totalInstallments}`,
        ]
          .filter(Boolean)
          .join(' · '),
      }
    }
    case 'subscription': {
      const subscription = finance.subscriptions.find(
        (row) => row.id === item.id,
      )
      return {
        title: subscription?.name ?? 'Assinatura',
        detail: `assinatura · ${onCard}`,
        kind: 'assinatura',
      }
    }
    case 'other':
      return {
        title: `Fatura ${card?.name ?? ''}`.trim(),
        detail: 'sem detalhe',
        kind: 'sem detalhe',
      }
  }
}

/** Day and time of a purchase or a bill; null for what has none. */
export function itemWhen(finance: Finance, item: OutflowItem): string | null {
  const row =
    item.source === 'expense'
      ? finance.expenses.find((entry) => entry.id === item.id)
      : item.source === 'bill'
        ? finance.bills.find((entry) => entry.id === item.id)
        : undefined
  return row
    ? whenLabel('spentOn' in row ? row.spentOn : null, row.occurredAt, today())
    : null
}
