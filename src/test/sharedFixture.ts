import type { ExpenseRow, Finance } from '../data/finance'
import { cents } from '../domain/money'
import { isoDate } from '../domain/months'
import { financeFixture } from './financeFixture'

const buy = (
  id: string,
  invoiceId: string,
  amount: number,
  day: string,
  whose: Partial<ExpenseRow>,
): ExpenseRow => ({
  id,
  invoiceId,
  description: `Compra ${id}`,
  amount: cents(amount),
  spentOn: isoDate(day),
  categoryId: null,
  ...whose,
})

/** Pai on both cards at the same time; Vini on one; Ana with nothing. */
export function sharedFixture(): Finance {
  const base = financeFixture()
  return {
    ...base,
    otherPerson: 'Pai',
    people: [
      { id: 'p1', name: 'Vini' },
      { id: 'p2', name: 'Ana' },
    ],
    expenses: [
      ...base.expenses,
      buy('pai1', 'v9a', 5000, '2026-09-04', { forOther: true }),
      buy('pai2', 'v9b', 7000, '2026-09-06', { forOther: true }),
      buy('pai3', 'v9a', 1000, '2026-09-08', { forOther: true }),
      buy('vini1', 'v9b', 3000, '2026-09-05', { personId: 'p1' }),
    ],
  }
}
