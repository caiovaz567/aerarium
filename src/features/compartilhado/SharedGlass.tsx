import { today } from '../../data/useFinance'
import { whenLabel } from '../../domain/timeline'
import { itemWhen } from '../meses/outflowText'
import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import type { Finance } from '../../data/finance'
import type { SharedView } from '../../data/shared'
import { formatMoney } from '../../domain/money'
import { monthLabel, monthName, type Month } from '../../domain/months'
import { OTHER } from '../../domain/people'
import { PixLine } from './PixLine'
import { BigMoney } from '../carteira/BigMoney'
import { OwedMonths } from '../carteira/OwedMonths'
import { Paid, PersonCards } from '../carteira/PersonCards'
import { cardPayback } from '../meses/paidBack'
import { Line, Section } from '../carteira/parts'
import { personCards, type WalletItem } from '../carteira/walletView'
import { describeOutflow } from '../meses/outflowText'
import { SpendingList } from '../meses/SpendingBlock'
import { TimelineView } from '../meses/TimelineView'
import { InvoiceDates } from './InvoiceDates'
import { sharedDates, sharedMonth, sharedOwed } from './sharedFinance'

const VIEWS = [
  ['cartao', 'Onde'],
  ['dia', 'Por dia'],
  ['categoria', 'Categoria'],
] as const
// Read only: tapping a purchase opens nothing.
const nothing = () => {}

/**
 * What someone owes on another person's cards, in the glass looks: the same
 * page the owner sees of them, from the other side. How much, how to pay it,
 * and what was bought on each card.
 */
export function SharedGlass({
  view,
  finance,
  month: ref,
  pathFor,
  children,
}: {
  readonly view: SharedView
  readonly finance: Finance
  readonly month: Month
  readonly pathFor: (month: Month) => string
  readonly children?: ReactNode
}) {
  const [shown, setShown] = useState<(typeof VIEWS)[number][0]>('cartao')
  const navigate = useNavigate()
  const { owed, paid, due } = sharedMonth(view, finance, ref)
  const { cards, loose, looseTotal } = personCards(finance, ref, OTHER)
  const dates = sharedDates(view, finance, ref)
  const name = monthName(ref).toLowerCase()
  // Seen here, marked only by the owner: a card, a Pix, or the whole month.
  const payback = cardPayback(finance, ref)
  const isBack = (item: WalletItem) =>
    item.source === 'bill' &&
    (due === 0 ||
      Boolean(finance.bills.find((entry) => entry.id === item.id)?.paidBackOn))
  const isPaid = (cardId: string | null, total: number) =>
    due === 0 || (cardId ? payback.isPaid(cardId, total) : loose.every(isBack))
  const row = (item: WalletItem, alone = false) => {
    const back = isBack(item)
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
          category?.name,
        ]
          .filter(Boolean)
          .join(' · ')}
        {...(alone && !back ? {} : { value: formatMoney(item.amount) })}
        {...(back && { under: <Paid /> })}
      />
    )
  }
  return (
    <div className="split shared-split">
      <div className="split-side">
        <div className="page-hero">
          <p className="page-month">{monthLabel(ref)}</p>
          <BigMoney value={due > 0 ? due : owed} />
          <p>
            {due > 0
              ? `Pra pagar ao ${view.ownerName}${paid > 0 ? `. Já pagou ${formatMoney(paid)}` : ''}`
              : owed > 0
                ? `Você já pagou ${name}`
                : `Nada seu em ${name}`}
          </p>
        </div>
        {view.pixKey && due > 0 && (
          <Section title={`Pix do ${view.ownerName}`}>
            {[<PixLine key="pix" view={view} />]}
          </Section>
        )}
        <OwedMonths
          months={sharedOwed(view, finance)}
          picked={ref}
          onPick={(month) => void navigate(pathFor(month), { replace: true })}
        />
      </div>
      <div className="split-main">
        {owed > 0 && (
          <>
            <div
              className="segmented views"
              role="group"
              aria-label="Ver suas compras"
            >
              {VIEWS.map(([id, label]) => (
                <button
                  type="button"
                  key={id}
                  aria-pressed={shown === id}
                  onClick={() => setShown(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            {shown === 'cartao' && (
              <>
                <PersonCards
                  key={ref}
                  cards={cards}
                  loose={{ items: loose, total: looseTotal }}
                  nameOf={({ card }) => `Suas compras no ${card.name}`}
                  row={row}
                  isPaid={isPaid}
                  dates={(cardId) => (
                    <InvoiceDates
                      dates={dates.find((item) => item.card.id === cardId)}
                    />
                  )}
                />
              </>
            )}
            {shown === 'dia' && (
              <TimelineView finance={finance} month={ref} onOpen={nothing} />
            )}
            {shown === 'categoria' && (
              <SpendingList finance={finance} month={ref} onOpen={nothing} />
            )}
          </>
        )}
        {children}
      </div>
    </div>
  )
}
