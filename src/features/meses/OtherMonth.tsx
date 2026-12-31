import { useState } from 'react'
import type { Finance, IncomeRow } from '../../data/finance'
import { monthOutflowItems, type OutflowItem } from '../../domain/categories'
import { cents, formatMoney, sumMoney, type Cents } from '../../domain/money'
import { cardPayback, payAll, type Payback } from './paidBack'
import { monthName, type Month } from '../../domain/months'
import { OtherByType } from './OtherByType'
import { SpendingList } from './SpendingBlock'
import { TimelineView } from './TimelineView'
import { ChangingText } from '../../ui/ChangingText'

type View = 'tipo' | 'data' | 'categoria'
// Like the owner's Saídas: "Por tipo" first, and it always opens there.
const VIEWS: [View, string][] = [
  ['tipo', 'Por tipo'],
  ['data', 'Por data'],
  ['categoria', 'Por categoria'],
]

/**
 * Profile of the other person ("Pai") or of someone in the list: what they spent on the owner's cards
 * this month (the total once), card by card, by date or by category.
 */
export function OtherMonth({
  finance,
  month,
  owed,
  due,
  person,
  onOpen,
  onPaid,
  onUndo,
  onCardUnpaid,
}: {
  readonly finance: Finance
  readonly month: Month
  /** Their part this month, and what they have not sent back yet. */
  readonly owed: Cents
  readonly due: Cents
  /** Someone in the list, instead of the other person. */
  readonly person?: { readonly id: string; readonly name: string }
  readonly onOpen: (item: OutflowItem) => void
  readonly onPaid: (back: Payback) => void
  readonly onUndo: () => void
  /** Unmarks one card: what was sent back for that invoice goes away. */
  readonly onCardUnpaid?: (incomes: readonly IncomeRow[]) => void
}) {
  const [view, setView] = useState<View>('tipo')
  const seen: Finance = person
    ? { ...finance, viewPerson: person.id }
    : { ...finance, viewAs: 'other' }
  const items = monthOutflowItems(month, seen)
  const total = sumMoney(items.map((item) => item.amount))
  const name = person?.name ?? finance.otherPerson!
  const of = person ? `de ${name}` : `do ${name}`
  // Card by card: paid when what came back for that invoice covers the part.
  const payback = cardPayback(finance, month, person)
  const cardPaid = onCardUnpaid && {
    isPaid: payback.isPaid,
    onChange: (cardId: string, amount: number, paid: boolean) => {
      if (!paid) return onCardUnpaid(payback.undo(cardId))
      const income = payback.pay(cardId, amount)
      if (income) onPaid({ income, bills: [] })
    },
  }
  return (
    <>
      <section className="hero" aria-label={`Resumo ${of}`}>
        <div className="hero-label">
          Gastos {of} em {monthName(month)}
        </div>
        <p className="hero-num">
          <ChangingText>{formatMoney(total)}</ChangingText>
        </p>
        {owed > 0 && due === 0 ? (
          <p className="paid-status">
            Pagou tudo de {monthName(month).toLowerCase()}.
            <button type="button" className="link-button" onClick={onUndo}>
              Desfazer
            </button>
          </p>
        ) : (
          <p className="bar-cap">
            {due > 0
              ? `Falta ${person ? '' : 'ele '}te devolver ${formatMoney(due)}${
                  owed > due
                    ? ` (já devolveu ${formatMoney(cents(owed - due))})`
                    : ''
                }.`
              : person
                ? 'Nos seus cartões. Você paga a fatura e a pessoa te devolve.'
                : 'Nos seus cartões. Você paga a fatura e ele te devolve.'}
          </p>
        )}
        {due > 0 && (
          <button
            type="button"
            className="btn primary self-start"
            onClick={() => onPaid(payAll(finance, month, due, person))}
          >
            {name} pagou
          </button>
        )}
      </section>
      <section className="block" aria-labelledby="compras-outro">
        <div className="block-head">
          <h2 id="compras-outro">Compras {of}</h2>
        </div>
        <div
          className="segmented views"
          role="group"
          aria-label={`Ver compras ${of}`}
        >
          {VIEWS.map(([key, label]) => (
            <button
              type="button"
              key={key}
              aria-pressed={view === key}
              onClick={() => setView(key)}
            >
              {label}
            </button>
          ))}
        </div>
        {view === 'tipo' && (
          <OtherByType
            finance={seen}
            month={month}
            onOpen={onOpen}
            cardPaid={cardPaid || undefined}
            empty={`Nada ${of} neste mês.`}
          />
        )}
        {view === 'data' && (
          <TimelineView finance={seen} month={month} onOpen={onOpen} />
        )}
        {view === 'categoria' && (
          <SpendingList finance={seen} month={month} onOpen={onOpen} />
        )}
      </section>
    </>
  )
}
