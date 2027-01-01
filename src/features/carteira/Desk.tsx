import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import type { Card, Finance } from '../../data/finance'
import { today } from '../../data/useFinance'
import { cardColor, deepColor } from '../../domain/cardColor'
import type { OutflowItem } from '../../domain/categories'
import { cents, formatMoney, sumMoney, type Cents } from '../../domain/money'
import type { Month } from '../../domain/months'
import { OTHER } from '../../domain/people'
import { Lens } from '../../glass/Lens'
import { followHeight } from '../../glass/spring'
import { CardArt } from '../../ui/CardArt'
import { CheckButton } from '../../ui/controls'
import { IncomeIcon, LayersIcon, PlusIcon, RepeatIcon } from '../../ui/icons'
import { cardInvoiceView } from '../cartao/cardView'
import { SharedOwed } from '../compartilhado/SharedOwed'
import { type CardOutflow, type monthView } from '../meses/monthView'
import { payAll, type Payback } from '../meses/paidBack'
import { SpendingList } from '../meses/SpendingBlock'
import { TimelineView } from '../meses/TimelineView'
import { BigMoney } from './BigMoney'
import { LatestFew } from './Latest'
import { MonthSays } from './parts'
import { joinNames, type WalletPerson } from './walletView'

/** A part of the month in one line: its total, and the dialog with all of it. */
interface Part {
  readonly total: Cents
  readonly onAll: () => void
}

/**
 * The wallet on a computer (glass looks): the balance on the picture, every
 * bank card as a card (its check, and what each person has in it), then what is
 * used every day (bills, who owes, the last purchases). Incomes, installments
 * and subscriptions are one line each, and where the money went closes the page.
 */
export function Desk({
  finance,
  month,
  view,
  idle,
  forecast,
  nav,
  main,
  left,
  people,
  bills,
  plans,
  latest,
  subscriptions,
  incomes,
  onCard,
  onCardPaid,
  onNewCard,
  onPerson,
  onPersonPaid,
  onPersonUndo,
  onItem,
}: {
  readonly finance: Finance
  readonly month: Month
  readonly view: ReturnType<typeof monthView>
  /** The cards without an invoice in the month. */
  readonly idle: readonly Card[]
  readonly forecast: boolean
  /** The month's name and arrows. */
  readonly nav: ReactNode
  readonly main: { readonly label: string; readonly run: () => void } | null
  /** Last month's cards still to pay. */
  readonly left: ReactNode
  readonly people: readonly WalletPerson[]
  /** The list, already with what each line opens. */
  readonly bills: {
    readonly list: ReactNode
    readonly count: number
    readonly paid: number
    readonly unpaid: Cents
  }
  /** The month's installments, whatever the card. */
  readonly plans: Part
  /** The last purchases, of any card or none. */
  readonly latest: {
    readonly finance: Finance
    readonly onOpen: (item: OutflowItem) => void
    readonly onAll: () => void
  }
  /** What is charged every month. */
  readonly subscriptions: Part
  /** With the notice of last month's leftover, when it changed. */
  readonly incomes: Part & { readonly notice: ReactNode }
  readonly onCard: (id: string) => void
  readonly onCardPaid: (item: CardOutflow, paid: boolean) => void
  readonly onNewCard: () => void
  readonly onPerson: (key: string) => void
  readonly onPersonPaid: (back: Payback, name: string) => void
  readonly onPersonUndo: (key: string) => void
  readonly onItem: (item: OutflowItem) => void
}) {
  const [by, setBy] = useState<'categoria' | 'dia'>('categoria')
  const { balance } = view
  // Fewer or more categories: the pane moves to its new height, never jumps.
  const spent = useRef<HTMLDivElement>(null)
  useEffect(() => followHeight(spent.current), [])
  const { count } = bills
  const debt = sumMoney(people.map((person) => person.due))
  return (
    <>
      <section className="desk-hero" aria-label="Resumo do mês">
        <div>
          {nav}
          <p className="desk-says">
            {balance.available < 0 ? 'Vai faltar' : 'Sobra'}
          </p>
          <BigMoney value={balance.available} />
          <MonthSays balance={balance} forecast={forecast} />
          {main && (
            <button type="button" className="wide-action" onClick={main.run}>
              {main.label}
            </button>
          )}
        </div>
        <div className="desk-owed">
          <SharedOwed />
          {left}
        </div>
      </section>

      <section className="desk-cards" aria-label="Cartões">
        {[...view.cards]
          .sort((a, b) => b.total - a.total)
          .map((item) => {
            const { card, invoice } = item
            const parts = [
              ...(finance.otherPerson && item.other > 0
                ? [{ name: finance.otherPerson, amount: item.other }]
                : []),
              ...item.people,
            ]
            return (
              <div
                key={invoice.id}
                className={`desk-card${invoice.paid ? ' paid' : ''}`}
                style={{ '--cc': deepColor(cardColor(card)) } as CSSProperties}
                data-row
              >
                <Lens tint={deepColor(cardColor(card))} />
                <button type="button" onClick={() => onCard(card.id)}>
                  <span className="desk-card-name">
                    <CardArt card={card} size="xs" />
                    <b>{card.name}</b>
                  </span>
                  <span className="desk-card-who">
                    {parts.map((part) => (
                      <span key={part.name}>
                        {part.name} {formatMoney(part.amount)}
                      </span>
                    ))}
                  </span>
                  <small>
                    {invoice.paid
                      ? 'paga'
                      : item.estimated
                        ? 'estimada'
                        : cardInvoiceView(card, finance, month, today())
                            .dueText}
                  </small>
                  <strong>{formatMoney(item.total)}</strong>
                </button>
                {!forecast && (
                  <CheckButton
                    checked={invoice.paid}
                    label={`fatura ${card.name}`}
                    onChange={(paid) => onCardPaid(item, paid)}
                  />
                )}
              </div>
            )
          })}
        {idle.map((card) => (
          <div
            key={card.id}
            className="desk-card"
            style={{ '--cc': deepColor(cardColor(card)) } as CSSProperties}
            data-row
          >
            <Lens tint={deepColor(cardColor(card))} />
            <button type="button" onClick={() => onCard(card.id)}>
              <span className="desk-card-name">
                <CardArt card={card} size="xs" />
                <b>{card.name}</b>
              </span>
              <span className="desk-card-who" />
              <small>sem fatura</small>
              <strong>{formatMoney(cents(0))}</strong>
            </button>
          </div>
        ))}
        <button type="button" className="desk-new" onClick={onNewCard}>
          <PlusIcon />
          Novo cartão
        </button>
      </section>

      <div className="desk-panes">
        <div className="desk-stack">
          <Pane
            title="Contas"
            value={bills.unpaid > 0 ? formatMoney(bills.unpaid) : undefined}
            note={
              bills.count
                ? `${bills.paid} de ${bills.count} ${bills.count > 1 ? 'pagas' : 'paga'}`
                : undefined
            }
          >
            {bills.count ? (
              <div className="desk-lines">{bills.list}</div>
            ) : (
              <p className="page-note">Nenhuma conta nesse mês.</p>
            )}
          </Pane>
        </div>
        <div className="desk-stack">
          {people.length > 0 && (
            <Pane title="Te devem" value={formatMoney(debt)}>
              <ul className="desk-lines">
                {people.map((person) => (
                  <li key={person.key} className="line desk-person" data-row>
                    <button
                      type="button"
                      className="line-main"
                      onClick={() => onPerson(person.key)}
                    >
                      <span className="line-text">
                        <b>{person.name}</b>
                        <small>
                          {person.owed > 0 && person.due === 0
                            ? 'devolveu tudo'
                            : person.cards.length > 2
                              ? `em ${person.cards.length} cartões`
                              : person.cards.length
                                ? joinNames(
                                    person.cards.map((card) => card.name),
                                  )
                                : person.owed > 0
                                  ? 'fora dos cartões'
                                  : 'nada nesse mês'}
                        </small>
                      </span>
                      <span className="line-value">
                        {formatMoney(person.due || person.owed)}
                      </span>
                    </button>
                    {!forecast && person.due > 0 && (
                      <button
                        type="button"
                        className="desk-pay"
                        aria-label={`${person.name} pagou`}
                        onClick={() =>
                          onPersonPaid(
                            payAll(
                              finance,
                              month,
                              person.due,
                              person.key === OTHER
                                ? undefined
                                : { id: person.key, name: person.name },
                            ),
                            person.name,
                          )
                        }
                      >
                        Pagou
                      </button>
                    )}
                    {!forecast && person.due === 0 && person.owed > 0 && (
                      <button
                        type="button"
                        className="desk-pay quiet"
                        aria-label={`Desfazer: ${person.name} pagou`}
                        onClick={() => onPersonUndo(person.key)}
                      >
                        Desfazer
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </Pane>
          )}
          <PartLine icon={<IncomeIcon />} name="Entradas" part={incomes}>
            {incomes.notice}
          </PartLine>
          <PartLine icon={<LayersIcon />} name="Parcelas" part={plans} />
          <PartLine
            icon={<RepeatIcon />}
            name="Assinaturas"
            part={subscriptions}
          />
        </div>
        <div className="desk-stack">
          <LatestFew
            finance={latest.finance}
            // About as tall as the bills beside it.
            count={Math.min(9, Math.max(4, Math.round(count * 0.85 - 1)))}
            onOpen={latest.onOpen}
          >
            {(list) => (
              <Pane title="Últimas compras">
                {list}
                <button
                  type="button"
                  className="see-all"
                  onClick={latest.onAll}
                >
                  Ver tudo
                </button>
              </Pane>
            )}
          </LatestFew>
        </div>
      </div>

      <div className="desk-where">
        <Pane
          title="Pra onde foi"
          end={
            <div
              className="segmented"
              role="group"
              aria-label="Ver os gastos por"
            >
              {(
                [
                  ['categoria', 'Categoria'],
                  ['dia', 'Dia'],
                ] as const
              ).map(([key, name]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={by === key}
                  onClick={() => setBy(key)}
                >
                  {name}
                </button>
              ))}
            </div>
          }
        >
          {/* A month of purchases is long: it scrolls in its own pane. */}
          <div className="desk-scroll" ref={spent}>
            {by === 'categoria' ? (
              <SpendingList
                finance={finance}
                month={month}
                onOpen={onItem}
                oneByOne
              />
            ) : (
              <TimelineView finance={finance} month={month} onOpen={onItem} />
            )}
          </div>
        </Pane>
      </div>
    </>
  )
}

function PartLine({
  icon,
  name,
  part,
  children,
}: {
  readonly icon: ReactNode
  readonly name: string
  readonly part: Part
  readonly children?: ReactNode
}) {
  return (
    <section className="glass desk-part" aria-label={name}>
      <Lens />
      <div>
        <i>{icon}</i>
        <h3>{name}</h3>
        <b>{formatMoney(part.total)}</b>
        <button
          type="button"
          className="row-button"
          aria-label={`Ver ${name.toLowerCase()}`}
          onClick={part.onAll}
        >
          Ver
        </button>
      </div>
      {children}
    </section>
  )
}

function Pane({
  title,
  value,
  note,
  end,
  children,
}: {
  readonly title: string
  readonly value?: string | undefined
  readonly note?: string | undefined
  readonly end?: ReactNode
  readonly children: ReactNode
}) {
  return (
    <section className="glass desk-pane" aria-label={title}>
      <Lens />
      <header>
        <h3>{title}</h3>
        {note && <small>{note}</small>}
        {value && <b>{value}</b>}
        {end}
      </header>
      {children}
    </section>
  )
}
