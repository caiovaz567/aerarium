import { today } from '../../data/useFinance'
import { whenLabel } from '../../domain/timeline'
import { itemWhen } from '../meses/outflowText'
import { useMemo, useState } from 'react'
import type { BillRow, Finance, IncomeRow } from '../../data/finance'
import type { OutflowItem } from '../../domain/categories'
import { formatMoney } from '../../domain/money'
import { monthLabel, type Month } from '../../domain/months'
import { OTHER } from '../../domain/people'
import { CheckButton } from '../../ui/controls'
import { cardPayback, payAll, type Payback } from '../meses/paidBack'
import { describeOutflow } from '../meses/outflowText'
import { SpendingList } from '../meses/SpendingBlock'
import { TimelineView } from '../meses/TimelineView'
import { BigMoney } from './BigMoney'
import { OwedMonths } from './OwedMonths'
import { PersonCards } from './PersonCards'
import { Line } from './parts'
import {
  personSays,
  personCards,
  personMonths,
  seenAs,
  walletPeople,
  type WalletItem,
} from './walletView'

const VIEWS = [
  ['cartao', 'Onde'],
  ['dia', 'Por dia'],
  ['categoria', 'Categoria'],
] as const

/**
 * What one person owes: the month asked for first, and every other one of
 * theirs a tap away, without going back to the home. What they bought is on
 * the cards they used; each can be marked as paid back on its own.
 */
export function PersonPage({
  finance: saved,
  month: asked,
  who: key,
  onOpen,
  onPaid,
  onBillBack,
  onUndo,
  onCardUnpaid,
}: {
  /** What is saved; the months ahead are worked out here. */
  readonly finance: Finance
  readonly month: Month
  /** OTHER, or the person's id. */
  readonly who: string
  readonly onOpen: (item: OutflowItem) => void
  readonly onPaid: (back: Payback, name: string) => void
  /** One Pix came back, or did not after all. */
  readonly onBillBack: (bill: BillRow, back: boolean) => void
  readonly onUndo: (month: Month) => void
  readonly onCardUnpaid: (incomes: readonly IncomeRow[]) => void
}) {
  const [view, setView] = useState<(typeof VIEWS)[number][0]>('cartao')
  const [month, setMonth] = useState(asked)
  const { finance: ahead, months } = useMemo(
    () => personMonths(saved, key, asked),
    [saved, key, asked],
  )
  // A month not created yet is only for looking.
  const forecast = !saved.months.some((item) => item.ref === month)
  const finance = forecast ? ahead : saved
  const person = walletPeople(finance, month).find((item) => item.key === key)
  if (!person) return null
  const { name, owed, due } = person
  const listed = key === OTHER ? undefined : { id: key, name }
  const { cards, loose, looseTotal, total } = personCards(finance, month, key)
  const payback = cardPayback(finance, month, listed)
  const row = (item: WalletItem, alone = false) => {
    const text = describeOutflow(finance, item)
    const category = finance.categories.find(
      (entry) => entry.id === item.categoryId,
    )
    const plan =
      item.source === 'installment'
        ? finance.plans.find((entry) => entry.id === item.id)
        : undefined
    // A Pix made for them: marked by itself when it comes back.
    const bill =
      item.source === 'bill'
        ? finance.bills.find((entry) => entry.id === item.id)
        : undefined
    return (
      <Line
        key={`${item.source}-${item.id}`}
        name={text.title}
        detail={[
          itemWhen(finance, item),
          whenLabel(null, plan?.occurredAt, today()),
          plan && `parcela ${item.number} de ${plan.totalInstallments}`,
          item.source === 'other' ? 'o resto da fatura' : category?.name,
          'note' in text && text.note,
        ]
          .filter(Boolean)
          .join(' · ')}
        {...(alone && !bill ? {} : { value: formatMoney(item.amount) })}
        {...(bill &&
          !forecast && {
            check: {
              label: `${text.title}, ${formatMoney(item.amount)}`,
              paid: Boolean(bill.paidBackOn),
              onChange: (back: boolean) => onBillBack(bill, back),
            },
          })}
        {...(!forecast && { onOpen: () => onOpen(item) })}
      />
    )
  }
  return (
    <div className="split">
      <div className="split-side">
        <div className="page-hero">
          <BigMoney value={due > 0 ? due : owed} />
          <p>
            {[monthLabel(month), personSays(person, cards, month)]
              .filter(Boolean)
              .join('. ')}
          </p>
        </div>
        {!forecast && due > 0 && (
          <button
            type="button"
            className="wide-action"
            onClick={() => onPaid(payAll(finance, month, due, listed), name)}
          >
            {name} pagou
            {cards.length + (loose.length ? 1 : 0) > 1 ? ' tudo' : ''}
          </button>
        )}
        {!forecast && owed > 0 && due === 0 && (
          <button
            type="button"
            className="wide-action quiet"
            onClick={() => onUndo(month)}
          >
            Desfazer o pagamento
          </button>
        )}
        <OwedMonths months={months} picked={month} onPick={setMonth} />
      </div>
      <div className="split-main">
        {total > 0 && (
          <>
            <div
              className="segmented views"
              role="group"
              aria-label={`Ver compras de ${name}`}
            >
              {VIEWS.map(([id, label]) => (
                <button
                  type="button"
                  key={id}
                  aria-pressed={view === id}
                  onClick={() => setView(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            {view === 'cartao' && (
              <>
                <PersonCards
                  key={month}
                  cards={cards}
                  loose={{ items: loose, total: looseTotal }}
                  nameOf={({ card }) => `${name} no ${card.name}`}
                  row={row}
                  check={
                    forecast
                      ? undefined
                      : ({ card, total: part }) => (
                          <CheckButton
                            checked={payback.isPaid(card.id, part)}
                            label={`parte de ${name} no ${card.name}`}
                            onChange={(paid) => {
                              if (!paid)
                                return onCardUnpaid(payback.undo(card.id))
                              const income = payback.pay(card.id, part)
                              if (income) onPaid({ income, bills: [] }, name)
                            }}
                          />
                        )
                  }
                />
              </>
            )}
            {view === 'dia' && (
              <TimelineView
                finance={seenAs(finance, key)}
                month={month}
                onOpen={onOpen}
              />
            )}
            {view === 'categoria' && (
              <SpendingList
                finance={seenAs(finance, key)}
                month={month}
                onOpen={onOpen}
              />
            )}
          </>
        )}
      </div>
    </div>
  )
}
