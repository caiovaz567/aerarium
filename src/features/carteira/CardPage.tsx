import { whenLabel } from '../../domain/timeline'
import { itemWhen } from '../meses/outflowText'
import { useState } from 'react'
import { ops } from '../../data/financeOps'
import type { Card, ExpenseRow, Finance, PlanRow } from '../../data/finance'
import { today, useFinanceOp } from '../../data/useFinance'
import type { OutflowItem } from '../../domain/categories'
import { chargedIn } from '../../domain/cardDates'
import { bankFillsOther, bankGap } from '../../domain/invoices'
import { cents, formatMoney, sumMoney, type Cents } from '../../domain/money'
import type { Month } from '../../domain/months'
import { isOwners, OTHER } from '../../domain/people'
import { BankTotalModal } from '../cartao/BankTotalModal'
import { cardInvoiceView, planLine, purchaseDays } from '../cartao/cardView'
import { CardChartBlock } from '../cartoes/CardChartBlock'
import { InvoiceStatementModal } from '../cartoes/InvoiceStatementModal'
import { OtherModal } from '../cartoes/OtherModal'
import { useEditor } from '../editar/editorContext'
import { CategoryBadge } from '../../ui/CategoryBadge'
import { useToast } from '../../ui/toastContext'
import { describeOutflow } from '../meses/outflowText'
import { BankCard, Line, Section } from './parts'
import { personCards, type WalletItem } from './walletView'

/** What an invoice is made of, in the order it is listed. */
const KINDS = [
  ['compras', 'Compras'],
  ['parcelas', 'Parcelas'],
  ['assinaturas', 'Assinaturas'],
] as const
type Kind = (typeof KINDS)[number][0]

/** "parcela 2 de 10 · 4 dez, 14:20". */
const parcel = (number: number, count: number, plan: PlanRow) =>
  [whenLabel(null, plan.occurredAt, today()), `parcela ${number} de ${count}`]
    .filter(Boolean)
    .join(' · ')

/** Whose part of the invoice is listed: the owner's or a person's key. */
const ME = 'me'

/** One line of the invoice, whoever it belongs to. */
interface Entry {
  readonly key: string
  readonly name: string
  readonly detail: string
  readonly amount: Cents
  readonly categoryId: string | null
  readonly onOpen?: (() => void) | undefined
}

/**
 * One card's month in the wallet: whose part (the owner's or each person's) and
 * everything in it, one kind after the other, or the months before and after.
 * The total of each kind is on top, and picking one leaves only that.
 */
export function CardPage({
  card,
  finance,
  month,
  forecast,
  onPaid,
  onExpense,
  onItem,
  onPerson,
  onMore,
}: {
  readonly card: Card
  readonly finance: Finance
  readonly month: Month
  readonly forecast: boolean
  readonly onPaid: (paid: boolean) => void
  readonly onExpense: (expense: ExpenseRow) => void
  readonly onItem: (item: OutflowItem) => void
  readonly onPerson: (key: string) => void
  readonly onMore: () => void
}) {
  const editor = useEditor()
  const run = useFinanceOp()
  const toast = useToast()
  const [picked, setPicked] = useState<string>(ME)
  const [history, setHistory] = useState(false)
  const [asked, setAsked] = useState<Kind | null>(null)
  const [dialog, setDialog] = useState<
    'bank' | 'other' | 'total' | 'statement' | null
  >(null)
  const close = () => setDialog(null)
  const view = cardInvoiceView(card, finance, month, today())
  const invoice = view.invoice
  const other = finance.otherPerson ?? null
  const shared = Boolean(other) || view.people.length > 0
  const gap = invoice ? bankGap(invoice, finance) : null
  const whole = cents(view.mine + view.otherShare + view.peopleShare)
  /** What someone else has in this invoice, sorted the same way. */
  const theirs = (key: string) => {
    const items =
      personCards(finance, month, key).cards.find(
        (item) => item.card.id === card.id,
      )?.items ?? []
    const of = (source: WalletItem['source']): readonly Entry[] =>
      items
        .filter((item) => item.source === source)
        .map((item) => {
          const plan = finance.plans.find((entry) => entry.id === item.id)
          return {
            key: `${item.source}-${item.id}`,
            name: describeOutflow(finance, item).title,
            detail:
              source === 'installment' && plan
                ? parcel(item.number!, plan.totalInstallments, plan)
                : (itemWhen(finance, item) ?? ''),
            amount: item.amount,
            categoryId: item.categoryId ?? null,
            onOpen: () => onItem(item),
          }
        })
    return {
      compras: of('expense'),
      parcelas: of('installment'),
      assinaturas: of('subscription'),
    }
  }
  const parts = [
    ...(other && view.otherShare > 0
      ? [{ key: OTHER, name: other, amount: view.otherShare }]
      : []),
    ...view.people.map((item) => ({
      key: item.personId,
      name: item.name,
      amount: item.amount,
    })),
  ]
  // Whoever is picked may leave the invoice (their part was deleted).
  const who = parts.some((part) => part.key === picked) ? picked : ME
  const person = parts.find((part) => part.key === who)
  const rest: Entry[] =
    invoice && who === (other ? OTHER : ME) && !forecast
      ? [
          {
            key: 'outros',
            name: 'Outros gastos',
            detail:
              invoice.otherAmount > 0
                ? 'o resto da fatura'
                : 'nenhum, toque pra colocar',
            amount: invoice.otherAmount,
            categoryId: null,
            onOpen: () => setDialog('other'),
          },
        ]
      : []
  const entries: Record<Kind, readonly Entry[]> =
    who === ME
      ? {
          compras: purchaseDays(card.id, month, finance)
            .flatMap((day) => day.items)
            .filter(isOwners)
            .map((item) => ({
              key: item.id,
              name: item.description,
              detail: [
                whenLabel(item.spentOn, item.occurredAt, today()),
                item.note,
              ]
                .filter(Boolean)
                .join(' · '),
              amount: item.amount,
              categoryId: item.categoryId ?? null,
              onOpen: () => onExpense(item),
            })),
          parcelas: finance.plans
            .filter((plan) => plan.cardId === card.id && isOwners(plan))
            .flatMap((plan) => planLine(plan, month, finance) ?? [])
            .map((line) => ({
              key: line.plan.id,
              name: line.plan.description,
              detail: parcel(line.number, line.totalInstallments, line.plan),
              amount: line.amount,
              categoryId: line.plan.categoryId ?? null,
              onOpen: () => editor.plan(line.plan.id),
            })),
          assinaturas: finance.subscriptions
            .filter((item) => item.cardId === card.id && chargedIn(item, month))
            .map((item) => ({
              key: item.id,
              name: item.name,
              detail: `dia ${item.chargeDay}`,
              amount: item.amount,
              categoryId: item.categoryId ?? null,
              onOpen: () => editor.subscription(item.id),
            })),
        }
      : theirs(who)
  const kinds = KINDS.map(([key, name]) => {
    const items =
      key === 'compras' ? [...entries.compras, ...rest] : entries[key]
    return { key, name, items, total: total(items) }
  }).filter((kind) => kind.items.length)
  // The kind picked may have left the invoice, or this person has none of it.
  const only =
    kinds.length > 1 ? kinds.find((kind) => kind.key === asked) : null
  const editsBank = Boolean(
    invoice && other && bankFillsOther(invoice.month, finance),
  )
  const wholeName = editsBank ? 'Total no banco' : 'Fatura toda'
  const wholeValue =
    editsBank && view.bankTotal === null
      ? 'Digitar'
      : formatMoney(
          editsBank && view.bankTotal !== null ? view.bankTotal : whole,
        )
  const openWhole = forecast
    ? undefined
    : editsBank
      ? () => setDialog('bank')
      : !other && !invoice?.paid
        ? () => setDialog('total')
        : undefined

  return (
    <div className="split">
      <div className="split-side">
        <BankCard
          card={card}
          amount={person ? person.amount : view.mine}
          detail={
            [
              view.final && `final ${view.final}`,
              !invoice
                ? 'sem fatura nesse mês'
                : invoice.paid
                  ? 'fatura paga'
                  : view.dueText,
            ]
              .filter(Boolean)
              .join(' · ') || null
          }
          big
        />
        <div className="card-actions">
          {invoice && !forecast && (
            <button
              type="button"
              className={`wide-action${invoice.paid ? ' quiet' : ''}`}
              onClick={() => onPaid(!invoice.paid)}
            >
              {invoice.paid ? 'Paga, desmarcar' : 'Marcar como paga'}
            </button>
          )}
          <button type="button" className="wide-action quiet" onClick={onMore}>
            Mais
          </button>
        </div>

        {/* Alone in it, the card above already says how much. */}
        {invoice && shared && (parts.length > 0 || openWhole) && (
          <section className="invoice-who" aria-label="De quem">
            <header>
              <h3>De quem</h3>
              {openWhole ? (
                <button type="button" onClick={openWhole}>
                  {wholeName} <b>{wholeValue}</b>
                </button>
              ) : (
                <span>
                  {wholeName} <b>{wholeValue}</b>
                </span>
              )}
            </header>
            <div
              role="group"
              aria-label="Ver a parte de"
              hidden={!parts.length}
            >
              {[{ key: ME, name: 'Você' }, ...parts].map((part) => (
                <button
                  key={part.key}
                  type="button"
                  aria-pressed={who === part.key}
                  onClick={() => setPicked(part.key)}
                >
                  {part.name}
                </button>
              ))}
            </div>
          </section>
        )}
        {gap !== null && (
          <p className="page-note" role="status">
            {gap > 0
              ? `O lançado passa do banco em ${formatMoney(gap)}.`
              : `Faltam ${formatMoney(cents(-gap))} pra bater com o banco.`}
          </p>
        )}
        {invoice?.bankTotalManual != null && (
          <p className="page-note">
            Total do banco ajustado à mão.{' '}
            {invoice.bankTotal != null &&
              `O banco mandou ${formatMoney(invoice.bankTotal)}. `}
            {invoice.bankTotalReason && `Motivo: ${invoice.bankTotalReason} `}
            <button
              type="button"
              className="link-button"
              onClick={() => {
                run(ops.adjustBankTotal(invoice, null))
                toast('Voltou pro total do banco', {
                  label: 'Desfazer',
                  onClick: () =>
                    run(
                      ops.adjustBankTotal(
                        invoice,
                        invoice.bankTotalManual ?? null,
                        invoice.bankTotalReason,
                      ),
                    ),
                })
              }}
            >
              Desfazer ajuste
            </button>
          </p>
        )}

        <div className="split-links">
          {person && (
            <button
              type="button"
              className="see-all"
              onClick={() => onPerson(person.key)}
            >
              Ver {person.name} em todos os cartões
            </button>
          )}
          {invoice && (
            <button
              type="button"
              className="see-all"
              onClick={() => setDialog('statement')}
            >
              Ver fatura completa
            </button>
          )}
        </div>
      </div>
      <div className="split-main">
        <div className="segmented" role="group" aria-label="O que ver">
          <button
            type="button"
            aria-pressed={!history}
            onClick={() => setHistory(false)}
          >
            Fatura
          </button>
          <button
            type="button"
            aria-pressed={history}
            onClick={() => setHistory(true)}
          >
            Histórico
          </button>
        </div>
        {history ? (
          <CardChartBlock
            card={card}
            finance={finance}
            month={month}
            part={
              who === OTHER
                ? 'other'
                : who !== ME
                  ? `person:${who}`
                  : shared
                    ? 'mine'
                    : 'total'
            }
          />
        ) : (
          <>
            {kinds.length > 1 && (
              <div
                className="invoice-kinds"
                role="group"
                aria-label="O que tem na fatura"
              >
                {kinds.map((kind) => (
                  <button
                    key={kind.key}
                    type="button"
                    aria-pressed={only?.key === kind.key}
                    onClick={() =>
                      setAsked(only?.key === kind.key ? null : kind.key)
                    }
                  >
                    {kind.name}
                    <b>{formatMoney(kind.total)}</b>
                  </button>
                ))}
              </div>
            )}
            {!kinds.length && (
              <p className="page-note">
                Nada {person ? `de ${person.name} ` : ''}nessa fatura.
              </p>
            )}
            {(only ? [only] : kinds).map((kind) => (
              <section
                key={kind.key}
                className="invoice-kind"
                aria-label={kind.name}
              >
                {/* Alone, or picked above, its name is already there. */}
                {!only && kinds.length > 1 && (
                  <h3>
                    {kind.name} <span>{formatMoney(kind.total)}</span>
                  </h3>
                )}
                <Entries
                  finance={finance}
                  entries={kind.items}
                  byCategory={kind.key === 'compras'}
                />
              </section>
            ))}
          </>
        )}
      </div>
      {dialog === 'statement' && invoice && (
        <InvoiceStatementModal
          card={card}
          invoice={invoice}
          finance={finance}
          onClose={close}
        />
      )}
      {dialog === 'bank' && invoice && other && (
        <BankTotalModal
          finance={finance}
          invoice={invoice}
          other={other}
          onClose={close}
        />
      )}
      {(dialog === 'other' || dialog === 'total') && invoice && (
        <OtherModal
          invoice={invoice}
          card={card}
          finance={finance}
          startWithTotal={dialog === 'total'}
          onClose={close}
          onSave={(changes) => {
            run(ops.updateInvoice(invoice, changes))
            close()
            toast('Salvo')
          }}
        />
      )}
    </div>
  )
}

const total = (list: readonly Entry[]) =>
  sumMoney(list.map((item) => item.amount))

/** The lines of a kind; purchases go under their category. */
function Entries({
  finance,
  entries,
  byCategory,
}: {
  readonly finance: Finance
  readonly entries: readonly Entry[]
  readonly byCategory: boolean
}) {
  const line = (item: Entry) => (
    <Line
      key={item.key}
      name={item.name}
      detail={item.detail || undefined}
      value={formatMoney(item.amount)}
      onOpen={item.onOpen}
    />
  )
  if (!byCategory) return <Section>{entries.map(line)}</Section>
  const known = finance.categories
    .map((category) => ({
      category,
      items: entries.filter((item) => item.categoryId === category.id),
    }))
    .filter((group) => group.items.length)
    .sort((a, b) => total(b.items) - total(a.items))
  const loose = entries.filter(
    (item) => !known.some((group) => group.category.id === item.categoryId),
  )
  // One purchase alone already says its value.
  const end = (items: readonly Entry[]) =>
    items.length > 1 ? formatMoney(total(items)) : undefined
  return (
    <>
      {known.map(({ category, items }) => (
        <Section
          key={category.id}
          title={category.name}
          mark={<CategoryBadge category={category} shape="round" />}
          end={end(items)}
        >
          {items.map(line)}
        </Section>
      ))}
      <Section
        title={known.length ? 'Sem categoria' : undefined}
        mark={<CategoryBadge category={null} shape="round" />}
        end={end(loose)}
      >
        {loose.map(line)}
      </Section>
    </>
  )
}
