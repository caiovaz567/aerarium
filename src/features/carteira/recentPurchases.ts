import type { Card, Finance } from '../../data/finance'
import { normalizeText } from '../../domain/categories'
import { isOwners } from '../../domain/people'

/** How many appear under the description. */
const MOST = 5

/** The owner's latest purchases, one per name, to launch again in one tap. */
export function recentPurchases(finance: Finance, cards: readonly Card[]) {
  const usable = new Set(cards.map((card) => card.id))
  const cardOf = new Map(finance.invoices.map((item) => [item.id, item.cardId]))
  const seen = new Set<string>()
  return [...finance.expenses]
    .filter(isOwners)
    .sort((a, b) => b.spentOn.localeCompare(a.spentOn))
    .flatMap((item) => {
      const name = normalizeText(item.description)
      if (!name || seen.has(name)) return []
      seen.add(name)
      const cardId = cardOf.get(item.invoiceId)
      return [
        {
          description: item.description,
          categoryId: item.categoryId ?? null,
          cardId: cardId && usable.has(cardId) ? cardId : null,
        },
      ]
    })
    .slice(0, MOST)
}
