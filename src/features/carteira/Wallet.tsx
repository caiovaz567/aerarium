import { isOwners, whoOf } from '../../domain/people'
import type { Payback } from '../meses/paidBack'
import { whenLabel } from '../../domain/timeline'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { useWide } from '../../app/headerSlotContext'
import { useProfile } from '../../app/profileContext'
import { monthPath } from '../../app/paths'
import type {
  BillRow,
  ExpenseRow,
  Finance,
  IncomeRow,
} from '../../data/finance'
import { today } from '../../data/useFinance'
import {
  groupByCategory,
  monthOutflowItems,
  type OutflowItem,
} from '../../domain/categories'
import { cents, formatMoney, sumMoney } from '../../domain/money'
import {
  addMonths,
  monthName,
  monthShort,
  type Month,
} from '../../domain/months'
import { Lens } from '../../glass/Lens'
import { fadeRows, springRows } from '../../glass/spring'
import {
  BankIcon,
  FileIcon,
  IncomeIcon,
  LayersIcon,
  PersonIcon,
  PieIcon,
  PlusIcon,
  RepeatIcon,
} from '../../ui/icons'
import { Modal } from '../../ui/Modal'
import { cardInvoiceView, shortDate } from '../cartao/cardView'
import { usePlanActions } from '../cartao/planActions'
import { SubscriptionsPage } from '../assinaturas/SubscriptionsPage'
import { SharedOwed } from '../compartilhado/SharedOwed'
import { WalletTop } from './WalletTop'
import { LookTip } from '../../app/LookTip'
import { useEditor } from '../editar/editorContext'
import { CarryHintRow } from '../meses/MonthBlocks'
import { MonthNav } from '../meses/MonthNav'
import {
  leftCards,
  type CardOutflow,
  type CarryHint,
  type LooseOutflow,
  type monthView,
} from '../meses/monthView'
import { categoryName, percent } from '../meses/categoryName'
import { SpendingList } from '../meses/SpendingBlock'
import { TimelineView } from '../meses/TimelineView'
import { InvitationBanner } from '../pessoas/InvitationBanner'
import { BigMoney } from './BigMoney'
import { CardPage } from './CardPage'
import { Desk } from './Desk'
import { LatestFew, LatestPage } from './Latest'
import { LeftBehind } from './LeftBehind'
import { BankCard, Line, MonthSays, Section, SteadyList, Tile } from './parts'
import { PersonPage } from './PersonPage'
import { InstallmentMark, PlansPage } from './PlansPage'
import { ownPlans, walletPeople } from './walletView'

type Page =
  | { readonly at: 'contas' | 'entradas' | 'gastos' }
  | { readonly at: 'parcelas' | 'ultimas' | 'assinaturas' }
  | {
      readonly at: 'cartao' | 'mais'
      readonly id: string
      /** An earlier month's invoice, still to pay. */
      readonly month?: Month
    }
  | { readonly at: 'pessoa'; readonly id: string }

export interface WalletActions {
  readonly onBillPaid: (bill: BillRow, paid: boolean) => void
  readonly onLoosePaid: (loose: LooseOutflow, paid: boolean) => void
  readonly onInvoicePaid: (card: CardOutflow, paid: boolean) => void
  readonly onInvoiceDelete: (card: CardOutflow) => void
  readonly onIncome: (income: IncomeRow) => void
  readonly onBill: (bill: BillRow) => void
  readonly onBillDelete: (bill: BillRow) => void
  readonly onIncomeDelete: (income: IncomeRow) => void
  readonly onExpense: (id: string) => void
  readonly onUseCarry: (hint: CarryHint) => void
  /** Someone sent money back: everything they owe, or one card. */
  readonly onPersonPaid: (back: Payback, name: string) => void
  /** One Pix made for someone came back, or did not after all. */
  readonly onBillBack: (bill: BillRow, back: boolean) => void
  readonly onPersonUndo: (key: string, month?: Month) => void
  readonly onCardUnpaid: (incomes: readonly IncomeRow[]) => void
}

/**
 * The month as a wallet (glass looks): the balance on the scene, the bank cards
 * as a stack and one pane with the rest. Everything opens in one dialog over
 * it, so the wallet never leaves the screen. On a computer the wallet stays on
 * the left and what is picked opens beside it, one thing at a time. Same numbers and same writes
 * as Meses; only the way in changes.
 */
export function Wallet({
  saved,
  finance,
  month,
  view,
  forecast,
  until,
  main,
  notice,
  actions,
}: {
  /** What is saved, for the month list. */
  readonly saved: Finance
  /** What is shown: the same, or with the forecast months. */
  readonly finance: Finance
  readonly month: Month
  readonly view: ReturnType<typeof monthView>
  readonly forecast: boolean
  readonly until: Month | null
  /** The month's next step: create it, or finish it. */
  readonly main: { readonly label: string; readonly run: () => void } | null
  /** Purchases from the bank waiting to be checked. */
  readonly notice?: { readonly count: number; readonly open: () => void }
  readonly actions: WalletActions
}) {
  const navigate = useNavigate()
  const editor = useEditor()
  const plans = usePlanActions(saved)
  const [stack, setStack] = useState<readonly Page[]>([])
  const [spentBy, setSpentBy] = useState<'categoria' | 'dia'>('categoria')
  const go = (next: Page) => setStack((list) => [...list, next])
  const back = () => setStack((list) => list.slice(0, -1))
  const close = () => setStack([])

  // An old address (a card, the subscriptions) asks for its dialog here.
  const { state, pathname } = useLocation()
  const wants = (state as { readonly open?: Page } | null)?.open ?? null
  const [answered, setAnswered] = useState<Page | null>(null)
  if (wants && wants !== answered) {
    setAnswered(wants)
    setStack([wants])
  }
  // Asked once: going back or reloading does not open it again.
  useEffect(() => {
    if (wants) void navigate(pathname, { replace: true, state: null })
  }, [wants, pathname, navigate])

  // Tapping someone in Pessoas picks them (like in Meses): here it opens them.
  const { profile, setProfile } = useProfile(finance)
  const asked = useRef<string | null>(null)
  useEffect(() => {
    if (profile === 'me' || asked.current === profile) return
    asked.current = profile
    setStack([{ at: 'pessoa', id: profile }])
    setProfile('me')
  }, [profile, setProfile])
  useEffect(() => {
    if (profile === 'me') asked.current = null
  }, [profile])

  const home = useRef<HTMLDivElement>(null)
  // Before the first paint: shown and then hidden to come in is a blink. The
  // cards only slide when the month changes, never when the app opens.
  const opened = useRef<Month | null>(null)
  useLayoutEffect(() => {
    const come = (opened.current ?? month) === month ? fadeRows : springRows
    opened.current = month
    come(home.current, '[data-row]')
  }, [month])

  const wide = useWide()
  const { balance } = view
  const people = walletPeople(finance, month)
  const debt = sumMoney(people.map((person) => person.due))
  const owing = people.filter((person) => person.owed > 0)
  const bills = view.bills
  const pending = [
    ...bills.filter((bill) => !bill.paid),
    ...view.loose.filter((item) => !item.paid),
  ]
  const settled = [
    ...bills.filter((bill) => bill.paid),
    ...view.loose.filter((item) => item.paid),
  ]
  // Already inside the invoices and the bills: shown for what each adds up to.
  const plansNow = ownPlans(finance, month)
  const active = finance.subscriptions
    .filter((item) => item.active)
    .sort((a, b) => a.chargeDay - b.chargeDay)
  const monthly = sumMoney(active.map((item) => item.amount))
  // The biggest invoice on top; paying one never takes it from its place.
  const stacked = [...view.cards].sort((a, b) => b.total - a.total)
  // A new card has no invoice yet: it is still there, to open and to edit.
  const idle = finance.cards.filter(
    (card) => !view.cards.some((item) => item.card.id === card.id),
  )
  const unpaid = sumMoney(pending.map((item) => item.amount))
  // Where most of the month went; the total is up in the balance.
  const most = groupByCategory(monthOutflowItems(month, finance))[0]
  const low = monthName(month).toLowerCase()

  const openItem = (item: OutflowItem) => {
    // A forecast is only for looking: nothing of it is saved.
    if (forecast) return
    if (item.source === 'bill') {
      const bill = bills.find((row) => row.id === item.id)
      if (bill) actions.onBill(bill)
    } else if (item.source === 'expense') actions.onExpense(item.id)
    else if (item.source === 'installment') editor.plan(item.id)
    else if (item.source === 'subscription') editor.subscription(item.id)
    else if (item.cardId) go({ at: 'cartao', id: item.cardId })
  }

  /** From a person's page, which goes through the months by itself. */
  const openTheirs = (item: OutflowItem) => {
    if (item.source === 'expense') actions.onExpense(item.id)
    else if (item.source === 'installment') editor.plan(item.id)
    else if (item.source === 'bill') {
      const bill = saved.bills.find((row) => row.id === item.id)
      if (bill) actions.onBill(bill)
    } else if (item.cardId) go({ at: 'cartao', id: item.cardId })
  }

  /** From "Últimas compras": it may be of any month. */
  const openAny = (item: OutflowItem) => {
    if (item.source === 'expense') return actions.onExpense(item.id)
    if (item.source === 'installment') return editor.plan(item.id)
    const bill = saved.bills.find((row) => row.id === item.id)
    if (bill) actions.onBill(bill)
  }

  const billLine = (item: BillRow | LooseOutflow, marked = false) => {
    if ('plan' in item)
      return (
        <Line
          key={item.plan.id}
          mark={marked && <InstallmentMark line={item} />}
          name={item.plan.description}
          detail={[
            whenLabel(null, item.plan.occurredAt, today()),
            marked
              ? `até ${monthShort(addMonths(month, item.totalInstallments - item.number))}`
              : `parcela ${item.number} de ${item.totalInstallments}`,
          ]
            .filter(Boolean)
            .join(' · ')}
          value={formatMoney(item.amount)}
          onOpen={forecast ? undefined : () => editor.plan(item.plan.id)}
          check={
            forecast
              ? undefined
              : {
                  label: item.plan.description,
                  paid: item.paid,
                  onChange: (paid) => actions.onLoosePaid(item, paid),
                }
          }
        />
      )
    const category = finance.categories.find(
      (row) => row.id === item.categoryId,
    )
    const nameOf = (row: BillRow) =>
      people.find((person) => person.key === whoOf(row))?.name
    return (
      <Line
        key={item.id}
        name={item.description}
        detail={
          item.autoDebitDay
            ? `débito automático, dia ${item.autoDebitDay}`
            : [
                whenLabel(null, item.occurredAt, today()),
                !isOwners(item) && `pra ${nameOf(item)}`,
                category?.name,
              ]
                .filter(Boolean)
                .join(' · ') || undefined
        }
        value={formatMoney(item.amount)}
        onOpen={forecast ? undefined : () => actions.onBill(item)}
        onDelete={
          wide && !forecast ? () => actions.onBillDelete(item) : undefined
        }
        check={
          forecast
            ? undefined
            : {
                label: item.description,
                paid: item.paid,
                onChange: (paid) => actions.onBillPaid(item, paid),
              }
        }
      />
    )
  }

  const allBills = [...pending, ...settled]
  const billList = allBills.length > 0 && (
    <SteadyList
      key={month}
      items={allBills.map((item) => ({
        id: 'plan' in item ? item.plan.id : item.id,
        line: billLine(item),
      }))}
    />
  )

  const incomeLine = (income: IncomeRow) => (
    <Line
      key={income.id}
      name={income.description}
      value={formatMoney(income.amount)}
      onOpen={forecast ? undefined : () => actions.onIncome(income)}
      onDelete={
        wide && !forecast ? () => actions.onIncomeDelete(income) : undefined
      }
    />
  )

  const cardOf = (id: string) => finance.cards.find((card) => card.id === id)
  const outflowOf = (id: string) =>
    view.cards.find((item) => item.card.id === id)

  /** Title and content of what is open; null when it is gone (deleted). */
  const contentOf = (page: Page) => {
    switch (page.at) {
      case 'contas':
        return {
          title: pending.length ? 'Falta pagar em contas' : 'Contas em dia',
          body: (
            <>
              <div className="page-hero">
                <BigMoney value={unpaid} />
              </div>
              {billList && <div className="lines">{billList}</div>}
              {!pending.length && !settled.length && (
                <p className="page-note">
                  Nenhuma conta nesse mês. Toque em Lançar pra colocar uma.
                </p>
              )}
            </>
          ),
        }
      case 'entradas':
        return {
          title: 'Entrou',
          body: (
            <>
              <div className="page-hero">
                <BigMoney value={balance.incomes} />
              </div>
              <Section>{view.incomes.map(incomeLine)}</Section>
              {!forecast && (
                <CarryHintRow
                  hint={view.carryHint}
                  onUse={actions.onUseCarry}
                />
              )}
              {!view.incomes.length && (
                <p className="page-note">Nenhuma entrada ainda.</p>
              )}
            </>
          ),
        }
      case 'pessoa': {
        const someone = people.find((item) => item.key === page.id)
        return someone
          ? {
              title: someone.due > 0 ? `${someone.name} te deve` : someone.name,
              body: (
                <PersonPage
                  key={someone.key}
                  finance={saved}
                  month={month}
                  who={someone.key}
                  onOpen={openTheirs}
                  onPaid={actions.onPersonPaid}
                  onBillBack={actions.onBillBack}
                  onUndo={(ref) => actions.onPersonUndo(someone.key, ref)}
                  onCardUnpaid={actions.onCardUnpaid}
                />
              ),
            }
          : null
      }
      case 'gastos':
        return {
          title: 'Pra onde foi',
          body: (
            <>
              <div
                className="segmented views"
                role="group"
                aria-label="Ver por"
              >
                {(
                  [
                    ['categoria', 'Categoria'],
                    ['dia', 'Dia'],
                  ] as const
                ).map(([key, name]) => (
                  <button
                    type="button"
                    key={key}
                    aria-pressed={spentBy === key}
                    onClick={() => setSpentBy(key)}
                  >
                    {name}
                  </button>
                ))}
              </div>
              {spentBy === 'dia' ? (
                <TimelineView
                  finance={finance}
                  month={month}
                  onOpen={openItem}
                />
              ) : (
                <div className="spending-view">
                  <SpendingList
                    finance={finance}
                    month={month}
                    onOpen={openItem}
                  />
                </div>
              )}
            </>
          ),
        }
      case 'ultimas':
        return {
          title: 'Últimas compras',
          body: <LatestPage finance={saved} onOpen={openAny} />,
        }
      case 'assinaturas':
        return { title: 'Assinaturas', body: <SubscriptionsPage /> }
      case 'parcelas':
        return {
          title: 'Parcelas',
          body: (
            <PlansPage
              finance={finance}
              month={month}
              loose={view.loose.map((item) => billLine(item, true))}
              onDelete={forecast ? undefined : plans.remove}
              onOpen={(plan) => !forecast && editor.plan(plan.id)}
              onNew={() => editor.plan(null)}
            />
          ),
        }
      case 'cartao': {
        const card = cardOf(page.id)
        const ref = page.month ?? month
        const outflow = page.month
          ? leftCards(saved, month, today()).find(
              (item) => item.card.id === page.id,
            )
          : outflowOf(page.id)
        return card
          ? {
              title: `Fatura de ${monthName(ref).toLowerCase()}`,
              body: (
                <CardPage
                  key={card.id}
                  card={card}
                  finance={page.month ? saved : finance}
                  month={ref}
                  forecast={forecast && !page.month}
                  onItem={page.month ? openTheirs : openItem}
                  onPaid={(paid) =>
                    outflow && actions.onInvoicePaid(outflow, paid)
                  }
                  onExpense={(row: ExpenseRow) =>
                    (page.month || !forecast) && actions.onExpense(row.id)
                  }
                  onPerson={(id) => go({ at: 'pessoa', id })}
                  onMore={() => go({ at: 'mais', id: card.id })}
                />
              ),
            }
          : null
      }
      case 'mais': {
        const card = cardOf(page.id)
        const outflow = outflowOf(page.id)
        const dates = card && cardInvoiceView(card, finance, month, today())
        const limit = dates?.limit
        return card
          ? {
              title: card.name,
              body: (
                <Section
                  {...(limit
                    ? {
                        title: 'Limite livre',
                        end: formatMoney(limit.available),
                      }
                    : {})}
                >
                  {[
                    <Line
                      key="editar"
                      name="Editar cartão"
                      detail={
                        [
                          card.closingDay &&
                            `Melhor dia pra comprar: ${card.closingDay}`,
                          dates?.nextDue &&
                            `próxima fatura ${shortDate(dates.nextDue)}`,
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'sem fechamento nem vencimento'
                      }
                      onOpen={() => editor.card(card.id)}
                    />,
                    <Line
                      key="parcela"
                      name="Cadastrar um parcelamento"
                      onOpen={() => editor.plan(null, { cardId: card.id })}
                    />,
                    ...(outflow && !forecast
                      ? [
                          <Line
                            key="excluir"
                            name={`Excluir a fatura de ${low}`}
                            onOpen={() => {
                              actions.onInvoiceDelete(outflow)
                              close()
                            }}
                          />,
                        ]
                      : []),
                  ]}
                </Section>
              ),
            }
          : null
      }
    }
  }

  const monthNav = (
    <MonthNav
      finance={saved}
      selected={month}
      pathFor={monthPath}
      forecastUntil={until}
    />
  )
  const top = (
    <>
      <WalletTop onSettings={close} />
      <LookTip />
      <InvitationBanner />
      <div className="wallet-top">{monthNav}</div>
    </>
  )
  const left = (
    <LeftBehind
      key={month}
      finance={saved}
      month={month}
      onOpen={(id, ref) => setStack([{ at: 'cartao', id, month: ref }])}
      onPaid={actions.onInvoicePaid}
    />
  )
  const wallet = (
    <>
      <section className="wallet-hero" aria-label="Resumo do mês">
        <small>{balance.available < 0 ? 'Vai faltar' : 'Sobra'}</small>
        <BigMoney value={balance.available} />
        <MonthSays balance={balance} forecast={forecast} />
        {/* Beside the cards it adds to; without any, a big button says it. */}
        {finance.cards.length > 0 && (
          <button
            type="button"
            className="glass wallet-new"
            aria-label="Novo cartão"
            onClick={() => editor.card(null)}
          >
            <Lens />
            <PlusIcon />
            Cartão
          </button>
        )}
      </section>
      {main && (
        <button type="button" className="wide-action" onClick={main.run}>
          {main.label}
        </button>
      )}

      <SharedOwed />
      {left}

      <section className="wallet-cards" aria-label="Cartões">
        {stacked.map((item) => (
          <BankCard
            key={item.card.id}
            paid={item.invoice.paid}
            card={item.card}
            amount={item.total}
            detail={
              item.invoice.paid
                ? 'paga'
                : cardInvoiceView(item.card, finance, month, today()).dueText
            }
            onOpen={() => setStack([{ at: 'cartao', id: item.card.id }])}
          />
        ))}
        {idle.map((card) => (
          <BankCard
            key={card.id}
            card={card}
            amount={cents(0)}
            detail="sem fatura"
            onOpen={() => setStack([{ at: 'cartao', id: card.id }])}
          />
        ))}
        {!finance.cards.length && (
          <button
            type="button"
            className="wide-action quiet"
            onClick={() => editor.card(null)}
          >
            Criar o primeiro cartão
          </button>
        )}
      </section>

      {Boolean(notice?.count) && (
        <section className="wallet-tiles" aria-label="Banco">
          <Tile
            icon={<BankIcon />}
            name="Compras do banco"
            value={`${notice!.count} ${notice!.count === 1 ? 'nova' : 'novas'}`}
            detail="pra conferir"
            onOpen={notice!.open}
          />
        </section>
      )}

      <LatestFew finance={saved} count={3} onOpen={openAny}>
        {(list) => (
          <section
            className="glass wallet-pane wallet-latest"
            aria-label="Últimas compras"
          >
            <Lens />
            <h3>Últimas compras</h3>
            {list}
            <button
              type="button"
              className="see-all"
              onClick={() => setStack([{ at: 'ultimas' }])}
            >
              Ver tudo
            </button>
          </section>
        )}
      </LatestFew>

      {owing.length > 0 && (
        <section className="wallet-owed" aria-label="Te devem">
          <div className="glass wallet-pane">
            <Lens />
            <h3>
              {debt > 0 ? 'Te devem' : 'Já te pagaram'}
              {debt > 0 && owing.length > 1 && <b>{formatMoney(debt)}</b>}
            </h3>
            <ul>
              {owing.map((person) => (
                <li key={person.key}>
                  <span className="day" aria-hidden="true">
                    <PersonIcon />
                  </span>
                  <span className="line-text">
                    <b>{person.name}</b>
                    <small>
                      {person.due === 0
                        ? 'já pagou'
                        : person.cards.length > 1
                          ? `em ${person.cards.length} cartões`
                          : person.cards[0]
                            ? `no ${person.cards[0].name}`
                            : 'fora dos cartões'}
                    </small>
                  </span>
                  <span className={`line-value${person.due > 0 ? '' : ' pos'}`}>
                    {formatMoney(person.due > 0 ? person.due : person.owed)}
                  </span>
                  <button
                    type="button"
                    className="row-button"
                    aria-label={`Ver ${person.name}`}
                    onClick={() => setStack([{ at: 'pessoa', id: person.key }])}
                  >
                    Ver
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <section className="wallet-tiles" aria-label="O mês">
        <Tile
          icon={<FileIcon />}
          name="Contas"
          value={formatMoney(unpaid)}
          onOpen={() => setStack([{ at: 'contas' }])}
        />
        <Tile
          icon={<IncomeIcon />}
          name="Entradas"
          value={formatMoney(balance.incomes)}
          tone="pos"
          onOpen={() => setStack([{ at: 'entradas' }])}
        />
        <Tile
          icon={<LayersIcon />}
          name="Parcelas"
          value={formatMoney(plansNow.total)}
          onOpen={() => setStack([{ at: 'parcelas' }])}
        />
        <Tile
          icon={<RepeatIcon />}
          name="Assinaturas"
          value={formatMoney(monthly)}
          onOpen={() => setStack([{ at: 'assinaturas' }])}
        />
        <Tile
          icon={<PieIcon />}
          name="Pra onde foi"
          value={most ? categoryName(finance, most.key) : 'Nada ainda'}
          detail={most && `${percent.format(most.share * 100)}% do que saiu`}
          onOpen={() => setStack([{ at: 'gastos' }])}
        />
      </section>
    </>
  )
  return (
    <div className={wide ? 'desk' : 'wallet-home'} ref={home}>
      <h2 className="visually-hidden">Carteira</h2>
      {wide ? <LookTip /> : top}
      {wide ? (
        <Desk
          finance={finance}
          month={month}
          view={view}
          idle={idle}
          forecast={forecast}
          nav={monthNav}
          main={main}
          left={left}
          people={people}
          bills={{
            list: billList,
            count: allBills.length,
            paid: settled.length,
            unpaid,
          }}
          plans={{
            total: plansNow.total,
            onAll: () => setStack([{ at: 'parcelas' }]),
          }}
          latest={{
            finance: saved,
            onOpen: openAny,
            onAll: () => setStack([{ at: 'ultimas' }]),
          }}
          subscriptions={{
            total: monthly,
            onAll: () => setStack([{ at: 'assinaturas' }]),
          }}
          incomes={{
            total: balance.incomes,
            onAll: () => setStack([{ at: 'entradas' }]),
            notice: !forecast && (
              <CarryHintRow hint={view.carryHint} onUse={actions.onUseCarry} />
            ),
          }}
          onCard={(id) => setStack([{ at: 'cartao', id }])}
          onCardPaid={actions.onInvoicePaid}
          onNewCard={() => editor.card(null)}
          onPerson={(id) => setStack([{ at: 'pessoa', id }])}
          onPersonPaid={actions.onPersonPaid}
          onPersonUndo={actions.onPersonUndo}
          onItem={openItem}
        />
      ) : (
        wallet
      )}
      {/* One over the other: what is below stays as it was left. */}
      {stack.map((page, index) => {
        const content = contentOf(page)
        return (
          content && (
            <Modal
              key={`${index}:${page.at}:${'id' in page ? page.id : ''}`}
              title={content.title}
              className={`wallet-modal${page.at === 'cartao' || page.at === 'pessoa' ? ' roomy' : ''}`}
              onClose={index > 0 ? back : close}
            >
              {content.body}
            </Modal>
          )
        )
      })}
    </div>
  )
}
