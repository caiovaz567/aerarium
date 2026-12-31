import type { Card, Finance } from '../../data/finance'
import { monthBalance, personBalance } from '../../domain/balance'
import { monthOutflowItems, type OutflowItem } from '../../domain/categories'
import { cents, formatMoney, sumMoney, type Cents } from '../../domain/money'
import { addMonths, monthName, type Month } from '../../domain/months'
import type { OwedMonth } from '../../domain/owed'
import { isOwners, OTHER, whoOf } from '../../domain/people'
import { forecastFinance } from '../meses/forecast'
import { cardsView } from '../cartao/cardView'
import {
  buildTimeline,
  timedItems,
  type TimedItem,
} from '../../domain/timeline'

/** Someone else who uses the cards: the other person or one in the list. */
export interface WalletPerson {
  /** OTHER for the other person, else the person's id. */
  readonly key: string
  readonly name: string
  /** Their part of the month, and what they have not sent back yet. */
  readonly owed: Cents
  readonly due: Cents
  /** Cards they used this month: often more than one. */
  readonly cards: readonly Card[]
}

/** Finance seen as one person's: only what is theirs. */
export const seenAs = (finance: Finance, key: string): Finance =>
  key === OTHER
    ? { ...finance, viewAs: 'other' }
    : { ...finance, viewPerson: key }

export function walletPeople(
  finance: Finance,
  month: Month,
): readonly WalletPerson[] {
  const cardsOf = (key: string) => {
    const used = new Set(
      monthOutflowItems(month, seenAs(finance, key)).map((item) => item.cardId),
    )
    return finance.cards.filter((card) => used.has(card.id))
  }
  const balance = monthBalance(month, finance)
  return [
    ...(finance.otherPerson
      ? [
          {
            key: OTHER,
            name: finance.otherPerson,
            owed: balance.otherOwed,
            due: balance.otherDue,
            cards: cardsOf(OTHER),
          },
        ]
      : []),
    ...(finance.people ?? []).map((person) => ({
      key: person.id,
      name: person.name,
      ...personBalance(month, finance, person.id),
      cards: cardsOf(person.id),
      gone: person.gone ?? false,
    })),
    // Whoever left the list is only in the months they were part of.
  ].filter((person) => !('gone' in person && person.gone) || person.owed > 0)
}

/**
 * Every month where someone has something, the ones ahead too: their
 * installments go past the last month created, which is then worked out as if
 * it had been. `asked` is always there.
 */
export function personMonths(finance: Finance, key: string, asked: Month) {
  const ends = finance.plans
    .filter((plan) => whoOf(plan) === key)
    .map((plan) => addMonths(plan.firstMonth, plan.totalInstallments - 1))
  const last = finance.months.at(-1)?.ref
  const cap = last && addMonths(last, 24)
  const far = [asked, ...ends].sort().at(-1)!
  const ahead = forecastFinance(finance, cap && far > cap ? cap : far)
  const months: OwedMonth[] = ahead.months.flatMap(({ ref }) => {
    const person = walletPeople(ahead, ref).find((item) => item.key === key)
    return person && (person.owed > 0 || ref === asked)
      ? [{ ref, owed: person.owed, due: person.due }]
      : []
  })
  return { finance: ahead, months }
}

export type WalletItem = OutflowItem | TimedItem

export interface PersonCard {
  readonly card: Card
  readonly total: Cents
  readonly items: readonly WalletItem[]
}

/**
 * What one person has in the month, card by card (they may use several at the
 * same time), newest purchase first and the installments after; then what is
 * paid apart from any card.
 */
export function personCards(finance: Finance, month: Month, key: string) {
  const { dated, fixed } = timedItems(month, seenAs(finance, key))
  const timeline = buildTimeline(dated, fixed)
  const items: readonly WalletItem[] = [
    ...timeline.days.flatMap((day) => day.items),
    ...timeline.fixed,
  ]
  const total = (list: readonly WalletItem[]) =>
    sumMoney(list.map((item) => item.amount))
  const cards: PersonCard[] = finance.cards.flatMap((card) => {
    const mine = items.filter((item) => item.cardId === card.id)
    return mine.length ? [{ card, items: mine, total: total(mine) }] : []
  })
  const loose = items.filter((item) => item.cardId === null)
  return { cards, loose, looseTotal: total(loose), total: total(items) }
}

/** Where someone stands in the month, in one sentence. */
export function personSays(
  { owed, due }: WalletPerson,
  cards: readonly PersonCard[],
  month: Month,
): string {
  const low = monthName(month).toLowerCase()
  if (owed === 0) return `Nada nos seus cartões em ${low}.`
  if (due === 0) return `Pagou tudo de ${low}.`
  if (due < owed)
    return `Já devolveu ${formatMoney(cents(owed - due))} de ${formatMoney(owed)}.`
  // The cards are listed right below.
  if (cards.length > 1) return ''
  return cards.length ? '' : 'Fora dos cartões.'
}

/** "Pai", "Pai e Vini", "Pai, Vini e Ana". */
export function joinNames(names: readonly string[]): string {
  if (names.length < 2) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`
}

/** The owner's own installments in the month, and what is left of them all. */
export function ownPlans(finance: Finance, month: Month) {
  const view = cardsView(finance, month)
  const lines = [
    ...view.blocks.flatMap((block) => block.plans),
    ...view.loose,
  ].filter((line) => isOwners(line.plan))
  return {
    lines,
    total: sumMoney(lines.map((line) => line.amount)),
    left: sumMoney(lines.map((line) => line.outstanding)),
  }
}
