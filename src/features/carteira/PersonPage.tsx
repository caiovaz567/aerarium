import { today } from '../../data/useFinance'
import { whenLabel } from '../../domain/timeline'
import { itemWhen } from '../meses/outflowText'
import { useState } from 'react'
import type { Finance, IncomeRow } from '../../data/finance'
import type { OutflowItem } from '../../domain/categories'
import { formatMoney } from '../../domain/money'
import type { Month } from '../../domain/months'
import { OTHER } from '../../domain/people'
import { CardArt } from '../../ui/CardArt'
import { CheckButton } from '../../ui/controls'
import { cardPayback, paidIncome } from '../meses/paidBack'
import { describeOutflow } from '../meses/outflowText'
import { SpendingList } from '../meses/SpendingBlock'
import { TimelineView } from '../meses/TimelineView'
import { BigMoney } from './BigMoney'
import { Line, Section } from './parts'
import {
  personSays,
  personCards,
  seenAs,
  type WalletItem,
  type WalletPerson,
} from './walletView'

const VIEWS = [
  ['cartao', 'Por cartão'],
  ['dia', 'Por dia'],
  ['categoria', 'Categoria'],
] as const

/**
 * One person's month: what they owe and what they bought on every card they
 * used, card by card. Each card can be marked as paid back on its own.
 */
export function PersonPage({
  finance,
  month,
  person,
  forecast,
  onOpen,
  onPaid,
  onUndo,
  onCardUnpaid,
}: {
  readonly finance: Finance
  readonly month: Month
  readonly person: WalletPerson
  readonly forecast: boolean
  readonly onOpen: (item: OutflowItem) => void
  readonly onPaid: (income: IncomeRow) => void
  readonly onUndo: () => void
  readonly onCardUnpaid: (incomes: readonly IncomeRow[]) => void
}) {
  const [view, setView] = useState<(typeof VIEWS)[number][0]>('cartao')
  const { key, name, owed, due } = person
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
        {...(alone ? {} : { value: formatMoney(item.amount) })}
        onOpen={() => onOpen(item)}
      />
    )
  }
  return (
    <div className="split">
      <div className="split-side">
        <div className="page-hero">
          <BigMoney value={due > 0 ? due : owed} />
          <p>{personSays(person, cards, month)}</p>
        </div>
        {!forecast && due > 0 && (
          <button
            type="button"
            className="wide-action"
            onClick={() => onPaid(paidIncome(finance, month, due, listed))}
          >
            {name} pagou{cards.length > 1 ? ' tudo' : ''}
          </button>
        )}
        {!forecast && owed > 0 && due === 0 && (
          <button type="button" className="wide-action quiet" onClick={onUndo}>
            Desfazer o pagamento
          </button>
        )}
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
                {cards.map(({ card, items, total: part }) => (
                  <section
                    className="lines person-card"
                    key={card.id}
                    aria-label={`${name} no ${card.name}`}
                  >
                    <div className="person-card-head">
                      <CardArt card={card} size="xs" />
                      <h3>{card.name}</h3>
                      <span className="line-value">{formatMoney(part)}</span>
                      {!forecast && (
                        <CheckButton
                          checked={payback.isPaid(card.id, part)}
                          label={`parte de ${name} no ${card.name}`}
                          onChange={(paid) => {
                            if (!paid)
                              return onCardUnpaid(payback.undo(card.id))
                            const income = payback.pay(card.id, part)
                            if (income) onPaid(income)
                          }}
                        />
                      )}
                    </div>
                    <ul>
                      {items.map((item) => row(item, items.length === 1))}
                    </ul>
                  </section>
                ))}
                <Section title="Fora dos cartões" end={formatMoney(looseTotal)}>
                  {loose.map((item) => row(item, loose.length === 1))}
                </Section>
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
