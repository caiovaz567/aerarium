import { today } from '../../data/useFinance'
import { whenLabel } from '../../domain/timeline'
import { itemWhen } from '../meses/outflowText'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import type { Finance } from '../../data/finance'
import type { SharedView } from '../../data/shared'
import { formatMoney } from '../../domain/money'
import { monthLabel, monthName, type Month } from '../../domain/months'
import { OTHER } from '../../domain/people'
import { PixLine } from './PixLine'
import { Lens } from '../../glass/Lens'
import { CardArt } from '../../ui/CardArt'
import { ChevronLeftIcon, ChevronRightIcon } from '../../ui/icons'
import { BigMoney } from '../carteira/BigMoney'
import { Line, Section } from '../carteira/parts'
import { personCards, type WalletItem } from '../carteira/walletView'
import { describeOutflow } from '../meses/outflowText'
import { SpendingList } from '../meses/SpendingBlock'
import { TimelineView } from '../meses/TimelineView'
import { sharedMonth } from './sharedFinance'

const VIEWS = [
  ['cartao', 'Por cartão'],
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
  const refs = finance.months.map((item) => item.ref)
  const at = refs.indexOf(ref)
  const { owed, paid, due } = sharedMonth(view, finance, ref)
  const { cards, loose, looseTotal } = personCards(finance, ref, OTHER)
  const name = monthName(ref).toLowerCase()
  const step = (month: Month | undefined, label: string, icon: ReactNode) =>
    month ? (
      <Link
        className="icon-button"
        aria-label={label}
        to={pathFor(month)}
        replace
      >
        {icon}
      </Link>
    ) : (
      <button type="button" className="icon-button" aria-label={label} disabled>
        {icon}
      </button>
    )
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
          category?.name,
        ]
          .filter(Boolean)
          .join(' · ')}
        {...(alone ? {} : { value: formatMoney(item.amount) })}
      />
    )
  }
  return (
    <div className="split shared-split">
      <div className="split-side">
        <div className="shared-month">
          <b>{monthLabel(ref)}</b>
          <div className="glass month-steps">
            <Lens />
            {step(refs[at - 1], 'Mês anterior', <ChevronLeftIcon />)}
            {step(refs[at + 1], 'Próximo mês', <ChevronRightIcon />)}
          </div>
        </div>
        <div className="page-hero">
          <BigMoney value={due > 0 ? due : owed} />
          <p>
            {due > 0
              ? `pra pagar ao ${view.ownerName}${paid > 0 ? `, já pagou ${formatMoney(paid)}` : ''}`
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
                {cards.map(({ card, items, total }) => (
                  <section
                    className="lines person-card"
                    key={card.id}
                    aria-label={`Suas compras no ${card.name}`}
                  >
                    <div className="person-card-head">
                      <CardArt card={card} size="xs" />
                      <h3>{card.name}</h3>
                      <span className="line-value">{formatMoney(total)}</span>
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
