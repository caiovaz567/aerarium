import { useProfile } from '../../app/profileContext'
import { useLook } from '../../app/look'
import { useEffect, useState, type MouseEvent } from 'react'
import { Navigate, useNavigate, useParams, useLocation } from 'react-router'
import { HeaderSlot } from '../../app/headerSlot'
import { useWide } from '../../app/headerSlotContext'
import { rememberScroll, takeScroll } from '../../app/scrollBack'
import { currentMonth, monthPath, parseMonth } from '../../app/paths'
import type {
  BillRow,
  ExpenseRow,
  Finance,
  IncomeRow,
} from '../../data/finance'
import type { OutflowItem } from '../../domain/categories'
import { ops } from '../../data/financeOps'
import { today, useFinance, useFinanceOp } from '../../data/useFinance'
import { personBalance } from '../../domain/balance'
import { monthLabel, monthName, type Month } from '../../domain/months'
import { addMonths } from '../../domain/months'
import { formatMoney } from '../../domain/money'
import { EmptyState } from '../../ui/EmptyState'
import { Wallet } from '../carteira/Wallet'
import { SharedEntry } from '../compartilhado/SharedEntry'
import { SharedOwed } from '../compartilhado/SharedOwed'
import { InvitationBanner } from '../pessoas/InvitationBanner'
import { WalletTop } from '../carteira/WalletTop'
import { LookTip } from '../../app/LookTip'
import { Lens } from '../../glass/Lens'
import { LoadError, Loading } from '../../ui/LoadStates'
import { useToast } from '../../ui/toastContext'
import { useEditor } from '../editar/editorContext'
import { BillModal, ExpenseModal, IncomeModal } from './EditModals'
import { expenseMonth, expenseMonths, saveExpense } from './expenseMove'
import { IncomesBlock } from './MonthBlocks'
import { OtherMonth } from './OtherMonth'
import { OwedBlock } from './OwedBlock'
import { allBack, type Payback } from './paidBack'
import { PersonOptions } from '../pessoas/PersonOptions'
import { useMonthEnter } from '../../ui/useMonthEnter'
import { ProfileSwitch } from './ProfileSwitch'
import { OutflowViews } from './OutflowViews'
import { NewMonthModal } from './MonthModals'
import { MonthNav } from './MonthNav'
import { MonthSummary } from './MonthSummary'
import { MoneyPlaces } from './MoneyPlaces'
import {
  createMonths,
  forecastFinance,
  forecastUntil,
  monthsUntil,
} from './forecast'
import {
  buildNewMonth,
  defaultMonth,
  monthDone,
  monthView,
  type CardOutflow,
  type CarryHint,
  type LooseOutflow,
} from './monthView'

type Dialog =
  | { readonly kind: 'income'; readonly id: string }
  | { readonly kind: 'bill'; readonly id: string }
  | { readonly kind: 'expense'; readonly id: string }
  | {
      readonly kind: 'new'
      readonly target: Month
      readonly previous: Month | null
    }

/** /meses and /: opens today's month, or the closest one that exists. */
export function MonthsIndex() {
  const state: unknown = useLocation().state
  const query = useFinance()
  if (query.isPending) return <Loading />
  const target = query.data && defaultMonth(query.data, currentMonth())
  return (
    <Navigate
      to={monthPath(target ?? currentMonth())}
      // What to open there (glass looks).
      state={state}
      replace
    />
  )
}

export function MonthsPage({
  at,
  notice,
}: {
  /** Glass looks: the month behind another page (Ajustes…), not in the address. */
  readonly at?: string | null
  /** Glass looks: purchases from the bank waiting to be checked. */
  readonly notice?: { readonly count: number; readonly open: () => void }
} = {}) {
  const { ym: asked } = useParams()
  const { glass } = useLook()
  const navigate = useNavigate()
  const query = useFinance()
  const run = useFinanceOp()
  const toast = useToast()
  const editor = useEditor()
  const wide = useWide()
  const { profile } = useProfile(query.data)
  const ym =
    asked ??
    at ??
    (query.data && defaultMonth(query.data, currentMonth())) ??
    undefined
  const enter = useMonthEnter(ym ?? '')
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const close = () => setDialog(null)
  // A new month starts from the top; back from a card in Cartões,
  // where it was. Braces matter: newer browsers return a promise from scrollTo.
  useEffect(() => {
    window.scrollTo(0, takeScroll(`/meses/${ym}`) ?? 0)
  }, [ym])

  if (query.isPending) return <Loading />
  // A failed background reload keeps showing what is already loaded.
  if (!query.data) return <LoadError onRetry={() => query.refetch()} />

  const finance: Finance = query.data
  const refs = finance.months.map((item) => item.ref)
  const selected = parseMonth(ym)
  const last = refs[refs.length - 1]

  const createMonth = (
    target: Month,
    previous: Month | null,
    options: { copy: boolean; carryover: boolean },
  ) => {
    run(ops.createMonth(buildNewMonth(finance, target, previous, options)))
    close()
    navigate(monthPath(target))
    toast(`${monthLabel(target)} criado`)
  }
  const newMonthDialog = dialog?.kind === 'new' && (
    <NewMonthModal
      finance={finance}
      target={dialog.target}
      previous={dialog.previous}
      onClose={close}
      onCreate={(options) =>
        createMonth(dialog.target, dialog.previous, options)
      }
    />
  )

  if (!last && glass)
    return (
      <div className={wide ? 'desk desk-start' : 'wallet-home'}>
        <h2 className="visually-hidden">Carteira</h2>
        {!wide && <WalletTop />}
        <LookTip />
        {!wide && <InvitationBanner />}
        <SharedOwed />
        <section className="glass wallet-pane wallet-start">
          <Lens />
          <h3>Suas contas</h3>
          <p>
            Crie o primeiro mês pra começar a controlar o que entra e o que sai.
          </p>
          <button
            type="button"
            className="wide-action"
            onClick={() =>
              setDialog({
                kind: 'new',
                target: currentMonth(),
                previous: null,
              })
            }
          >
            Criar {monthLabel(currentMonth())}
          </button>
        </section>
        {newMonthDialog}
      </div>
    )
  if (!last)
    return (
      <>
        <h2 className="visually-hidden">Meses</h2>
        <SharedEntry />
        <HeaderSlot>
          <ProfileSwitch finance={finance} />
        </HeaderSlot>
        <EmptyState
          title="Nenhum mês ainda"
          action={
            <button
              type="button"
              className="btn primary"
              onClick={() =>
                setDialog({
                  kind: 'new',
                  target: currentMonth(),
                  previous: null,
                })
              }
            >
              Criar {monthLabel(currentMonth())}
            </button>
          }
        >
          Crie o primeiro mês pra começar.
        </EmptyState>
        {newMonthDialog}
      </>
    )

  // Past the last month: a forecast, as if it had been created (not saved).
  const until = forecastUntil(finance)
  const forecast =
    selected !== null && selected > last && until !== null && selected <= until
  if (!selected || (!refs.includes(selected) && !forecast))
    return (
      <Navigate
        to={monthPath(defaultMonth(finance, currentMonth()) ?? last)}
        replace
      />
    )

  const shown = forecast ? forecastFinance(finance, selected) : finance
  // A forecast is only for looking: its rows are not saved, so nothing opens.
  // Switching views, filtering and opening a card's items still work.
  const onlyLook = (event: MouseEvent) => {
    const target = event.target as HTMLElement
    if (target.closest('.segmented, .card-filter, [aria-expanded]')) return
    event.preventDefault()
    event.stopPropagation()
  }
  const view = monthView(shown, selected)

  const deleteIncome = (income: IncomeRow) => {
    run(ops.removeIncome(income))
    close()
    toast(`${income.description} excluído`, {
      label: 'Desfazer',
      onClick: () => run(ops.restoreIncome(income)),
    })
  }
  const deleteBill = (bill: BillRow) => {
    run(ops.removeBill(bill))
    close()
    toast(`${bill.description} excluído`, {
      label: 'Desfazer',
      onClick: () => run(ops.restoreBill(bill)),
    })
  }
  const deleteInvoice = ({ invoice, card }: CardOutflow) => {
    const expenses = finance.expenses.filter(
      (item) => item.invoiceId === invoice.id,
    )
    run(ops.removeInvoice(invoice))
    toast(`Fatura ${card.name} excluída`, {
      label: 'Desfazer',
      onClick: () => run(ops.restoreInvoice(invoice, expenses, today())),
    })
  }
  const loosePaid = (item: LooseOutflow, paid: boolean) => {
    const day = today()
    run(ops.loosePaid(item.plan, selected, paid, day))
    const remaining = item.remaining + (paid ? -1 : 1)
    toast(
      paid
        ? `${item.plan.description}: ${remaining ? `faltam ${remaining}` : 'quitado'}`
        : `${item.plan.description}: pagamento desfeito`,
      {
        label: 'Desfazer',
        onClick: () => run(ops.loosePaid(item.plan, selected, !paid, day)),
      },
    )
  }

  const income =
    dialog?.kind === 'income'
      ? view.incomes.find((item) => item.id === dialog.id)
      : undefined
  const bill =
    dialog?.kind === 'bill'
      ? // "Últimas compras" opens those of any month.
        (view.bills.find((item) => item.id === dialog.id) ??
        finance.bills.find((item) => item.id === dialog.id))
      : undefined
  // A card's invoice lives in Cartões, with everything in it.
  const openInvoice = (invoiceId: string) => {
    const row = finance.invoices.find((item) => item.id === invoiceId)
    if (!row) return
    rememberScroll(`/meses/${ym}`)
    navigate(`/cartoes?mes=${row.month}&cartao=${row.cardId}`, {
      state: { from: 'meses' },
    })
  }
  const expense =
    dialog?.kind === 'expense'
      ? finance.expenses.find((item) => item.id === dialog.id)
      : undefined
  const removeExpense = (row: ExpenseRow) => {
    run(ops.removeExpense(row))
    toast('Gasto removido', {
      label: 'Desfazer',
      onClick: () => run(ops.restoreExpense(row)),
    })
  }
  const openOutflow = (item: OutflowItem) => {
    if (item.source === 'bill') setDialog({ kind: 'bill', id: item.id })
    else if (item.source === 'expense')
      setDialog({ kind: 'expense', id: item.id })
    else if (item.source === 'other') openInvoice(item.id)
    else if (item.source === 'installment') editor.plan(item.id)
    else editor.subscription(item.id)
  }

  const summary = <MonthSummary month={selected} balance={view.balance} />
  // All paid and settled: the person closes the month and goes to the next,
  // which starts with what was left. Done that way, it goes to "Arquivados".
  const next = addMonths(selected, 1)
  const finish = () => {
    const snapshot = buildNewMonth(finance, next, selected, {
      copy: true,
      carryover: true,
    })
    run(ops.createMonth(snapshot))
    navigate(monthPath(next))
    toast(
      `${monthName(selected)} finalizado: ${monthName(next).toLowerCase()} começou com a sobra de ${formatMoney(view.balance.available)}`,
      {
        label: 'Desfazer',
        onClick: () => {
          run(ops.removeMonth(snapshot))
          navigate(monthPath(selected))
        },
      },
    )
  }
  const finishBlock = !forecast &&
    !refs.includes(next) &&
    monthDone(finance, selected) && (
      <section className="block finish-block" aria-labelledby="finalizar">
        <div className="owed-text">
          <h2 id="finalizar">Tudo pago em {monthName(selected)}</h2>
          <small>
            {finance.otherPerson
              ? `${finance.otherPerson} também acertou a parte dele. `
              : ''}
            {monthName(next)} começa com a sobra de{' '}
            {formatMoney(view.balance.available)}.
          </small>
        </div>
        <button type="button" className="btn primary" onClick={finish}>
          Finalizar {monthName(selected).toLowerCase()}
        </button>
      </section>
    )
  // "Pai pagou", in your view and in his: settles his part of the month.
  const settle = ({ income, bills }: Payback, name: string, says: string) => {
    if (income) run(ops.restoreIncome(income))
    for (const bill of bills) run(ops.billPaidBack(bill, today()))
    toast(`${income?.description ?? `${name} devolveu`}: ${says}`, {
      label: 'Desfazer',
      onClick: () => {
        if (income) run(ops.removeIncome(income))
        for (const bill of bills) run(ops.billPaidBack(bill, null))
      },
    })
  }
  const unsettle = (ref: Month, name: string, personId: string | null) => {
    const back = allBack(finance, ref, personId)
    for (const income of back.incomes) run(ops.removeIncome(income))
    for (const bill of back.bills) run(ops.billPaidBack(bill, null))
    toast(`${name} pagou: desfeito`, {
      label: 'Refazer',
      onClick: () => {
        for (const income of back.incomes) run(ops.restoreIncome(income))
        for (const bill of back.bills)
          run(ops.billPaidBack(bill, bill.paidBackOn ?? today()))
      },
    })
  }
  const otherPaid = (back: Payback) =>
    settle(back, finance.otherPerson!, 'parte dele acertada')
  const undoPaid = (ref: Month = selected) =>
    unsettle(ref, finance.otherPerson!, null)
  // Unmarks one card of the person: what came back for that invoice goes.
  const cardUnpaid = (incomes: readonly IncomeRow[]) => {
    for (const income of incomes) run(ops.removeIncome(income))
    toast('Desmarcado', {
      label: 'Desfazer',
      onClick: () => {
        for (const income of incomes) run(ops.restoreIncome(income))
      },
    })
  }
  const personLooked = finance.people?.find((item) => item.id === profile)
  const undoPersonPaid = (
    person: { id: string; name: string },
    ref: Month = selected,
  ) => unsettle(ref, person.name, person.id)
  const personPaid = (back: Payback, name = 'Pessoa') =>
    settle(back, name, 'parte acertada')
  // In your view: who in your list owes you this month.
  const peopleOwed = (finance.people ?? []).flatMap((person) => {
    const { owed, due } = personBalance(selected, shown, person.id)
    return owed > 0
      ? [
          <OwedBlock
            key={person.id}
            finance={shown}
            month={selected}
            owed={owed}
            due={due}
            person={person}
            onPaid={personPaid}
            onUndo={() => undoPersonPaid(person)}
          />,
        ]
      : []
  })
  const owed = finance.otherPerson && (
    <OwedBlock
      finance={shown}
      month={selected}
      owed={view.balance.otherOwed}
      due={view.balance.otherDue}
      onPaid={otherPaid}
      onUndo={() => undoPaid()}
    />
  )
  const outflows = (
    <OutflowViews
      finance={shown}
      month={selected}
      onOpen={openOutflow}
      view={view}
      categories={finance.categories}
      otherPerson={finance.otherPerson}
      onInvoice={(item) => openInvoice(item.invoice.id)}
      onInvoicePaid={(item, paid) =>
        run(ops.invoicePaid(item.invoice, paid, today()))
      }
      onInvoiceDelete={deleteInvoice}
      onLoosePaid={loosePaid}
      onLooseOpen={(item) => editor.plan(item.plan.id)}
      onBill={(item) => setDialog({ kind: 'bill', id: item.id })}
      onBillPaid={(item, paid) => run(ops.billPaid(item, paid, today()))}
      onBillDelete={deleteBill}
    />
  )
  const carryOver = (hint: CarryHint) => {
    run(
      ops.updateIncome(hint.income, {
        description: hint.income.description,
        amount: hint.available,
      }),
    )
    toast(`Sobra de ${monthName(hint.previous)} colocada`)
  }
  const incomes = (
    <IncomesBlock
      incomes={view.incomes}
      total={view.balance.incomes}
      carryHint={view.carryHint}
      onEdit={(item) => setDialog({ kind: 'income', id: item.id })}
      onDelete={deleteIncome}
      onUseCarry={carryOver}
    />
  )

  const dialogs = (
    <>
      {income && (
        <IncomeModal
          income={income}
          onClose={close}
          onDelete={() => deleteIncome(income)}
          onSave={(changes) => {
            run(ops.updateIncome(income, changes))
            close()
            toast('Salvo')
          }}
        />
      )}
      {bill && (
        <BillModal
          bill={bill}
          cards={finance.cards}
          categories={finance.categories}
          otherPerson={finance.otherPerson}
          people={finance.people}
          onClose={close}
          onDelete={() => deleteBill(bill)}
          onSave={(changes) => {
            run(ops.updateBill(bill, changes, today()))
            close()
            toast('Salvo')
          }}
        />
      )}
      {expense && (
        <ExpenseModal
          expense={expense}
          categories={finance.categories}
          otherPerson={finance.otherPerson}
          people={finance.people}
          month={expenseMonth(finance, expense)}
          months={expenseMonths(finance, expense)}
          onClose={close}
          onDelete={() => {
            close()
            removeExpense(expense)
          }}
          onSave={(changes) => {
            run(saveExpense(finance, expense, changes))
            close()
            toast(
              changes.month
                ? `Salvo, na fatura de ${monthName(changes.month).toLowerCase()}`
                : 'Salvo',
            )
          }}
        />
      )}
    </>
  )
  const createUntil = () => {
    const months = createMonths(monthsUntil(finance, selected))
    run(months.op)
    toast(`${monthName(addMonths(last, 1))} a ${monthName(selected)} criados`, {
      label: 'Desfazer',
      onClick: () => run(months.undo),
    })
  }

  if (glass) {
    const canFinish =
      !forecast && !refs.includes(next) && monthDone(finance, selected)
    return (
      <>
        <Wallet
          saved={finance}
          finance={shown}
          month={selected}
          view={view}
          forecast={forecast}
          until={until}
          notice={notice}
          main={
            forecast
              ? selected === addMonths(last, 1)
                ? {
                    label: `Criar ${monthLabel(selected)}`,
                    run: () =>
                      setDialog({
                        kind: 'new',
                        target: selected,
                        previous: last,
                      }),
                  }
                : {
                    label: `Criar até ${monthLabel(selected)}`,
                    run: createUntil,
                  }
              : canFinish
                ? {
                    label: `Finalizar ${monthName(selected).toLowerCase()}`,
                    run: finish,
                  }
                : null
          }
          actions={{
            onBillPaid: (item, paid) => run(ops.billPaid(item, paid, today())),
            onLoosePaid: loosePaid,
            onInvoicePaid: ({ invoice, card }, paid) => {
              const day = today()
              run(ops.invoicePaid(invoice, paid, day))
              toast(
                paid
                  ? `Fatura ${card.name} paga`
                  : `Fatura ${card.name} em aberto`,
                {
                  label: 'Desfazer',
                  onClick: () => run(ops.invoicePaid(invoice, !paid, day)),
                },
              )
            },
            onInvoiceDelete: deleteInvoice,
            onIncome: (item) => setDialog({ kind: 'income', id: item.id }),
            onBill: (item) => setDialog({ kind: 'bill', id: item.id }),
            onBillDelete: deleteBill,
            onIncomeDelete: deleteIncome,
            onExpense: (id) => setDialog({ kind: 'expense', id }),
            onUseCarry: carryOver,
            onPersonPaid: personPaid,
            onBillBack: (bill, back) => {
              run(ops.billPaidBack(bill, back ? today() : null))
              toast(
                `${bill.description}: ${back ? 'devolvido' : 'ainda te devem'}`,
                {
                  label: 'Desfazer',
                  onClick: () =>
                    run(ops.billPaidBack(bill, bill.paidBackOn ?? null)),
                },
              )
            },
            onPersonUndo: (key, ref) => {
              const person = finance.people?.find((item) => item.id === key)
              if (person) undoPersonPaid(person, ref)
              else undoPaid(ref)
            },
            onCardUnpaid: cardUnpaid,
          }}
        />
        {newMonthDialog}
        {dialogs}
      </>
    )
  }

  return (
    <>
      <h2 className="visually-hidden">Meses</h2>
      <SharedEntry />
      <HeaderSlot>
        <ProfileSwitch finance={finance} />
        <MonthNav
          finance={finance}
          selected={selected}
          pathFor={monthPath}
          forecastUntil={until}
        />
      </HeaderSlot>
      {forecast && (
        <section className="forecast-note" aria-label="Previsão">
          <p>
            <b>Previsão.</b> {monthName(selected)} ainda não foi criado: aqui
            estão as parcelas, as assinaturas e o que se repete do último mês.
            Lance algo nele e ele é criado sozinho.
          </p>
          {selected === addMonths(last, 1) ? (
            <button
              type="button"
              className="btn primary"
              onClick={() =>
                setDialog({ kind: 'new', target: selected, previous: last })
              }
            >
              Criar {monthLabel(selected)}
            </button>
          ) : (
            <button type="button" className="btn primary" onClick={createUntil}>
              Criar até {monthLabel(selected)}
            </button>
          )}
        </section>
      )}
      {newMonthDialog}
      {/* One column on phones; on a wide screen, the summary and Saídas on
          the left, what the other person owes and Entradas beside them. */}
      <div
        className={[
          'month-grid',
          enter,
          wide && profile === 'me' && 'page-cols',
          forecast && 'forecast-view',
        ]
          .filter(Boolean)
          .join(' ')}
        onClickCapture={forecast ? onlyLook : undefined}
      >
        {personLooked ? (
          <>
            <OtherMonth
              key={personLooked.id}
              finance={shown}
              month={selected}
              person={personLooked}
              owed={personBalance(selected, shown, personLooked.id).owed}
              due={personBalance(selected, shown, personLooked.id).due}
              onOpen={openOutflow}
              onPaid={personPaid}
              onUndo={() => undoPersonPaid(personLooked)}
              onCardUnpaid={forecast ? undefined : cardUnpaid}
            />
            {!forecast && (
              <PersonOptions finance={finance} person={personLooked} />
            )}
          </>
        ) : profile === 'other' ? (
          <>
            <OtherMonth
              finance={shown}
              month={selected}
              owed={view.balance.otherOwed}
              due={view.balance.otherDue}
              onOpen={openOutflow}
              onPaid={otherPaid}
              onUndo={() => undoPaid()}
              onCardUnpaid={forecast ? undefined : cardUnpaid}
            />
            {!forecast && <PersonOptions finance={finance} />}
          </>
        ) : (
          <>
            {wide ? (
              <>
                <div className="page-main">
                  {summary}
                  {finishBlock}
                  {outflows}
                </div>
                <div className="page-side">
                  {owed}
                  {peopleOwed}
                  {incomes}
                  <MoneyPlaces finance={shown} month={selected} />
                </div>
              </>
            ) : (
              <>
                {summary}
                {finishBlock}
                {owed}
                {peopleOwed}
                {outflows}
                {incomes}
              </>
            )}
          </>
        )}
      </div>

      {dialogs}
    </>
  )
}
