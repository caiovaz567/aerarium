import { useLook } from '../../app/look'
import { useState } from 'react'
import { CASH, isBankKey, paidFromName } from '../../domain/banks'
import { BankLogo } from '../../ui/BankLogo'
import { CardIcon, ChevronDownIcon, WalletIcon } from '../../ui/icons'
import type { BillRow, IncomeRow } from '../../data/finance'
import { formatMoney, type Cents } from '../../domain/money'
import { monthName } from '../../domain/months'
import type { Category } from '../../domain/categories'
import { CardArt } from '../../ui/CardArt'
import { CategoryBadge } from '../../ui/CategoryBadge'
import { CheckButton, TrashButton } from '../../ui/controls'
import type {
  CardOutflow,
  CarryHint,
  InvoiceLine,
  LooseOutflow,
} from './monthView'

const EMPTY = 'Toca no + pra lançar.'

/** What an invoice holds of the owner's, item by item. */
function InvoiceLines({
  id,
  lines,
  categories,
}: {
  readonly id: string
  readonly lines: readonly InvoiceLine[]
  readonly categories: readonly Category[]
}) {
  return (
    <ul className="invoice-lines" id={id}>
      {lines.map((line) => {
        const category = categories.find((item) => item.id === line.categoryId)
        // "Assinatura · Assinaturas" says the same thing twice.
        const named =
          category &&
          !category.name.toLowerCase().startsWith(line.detail.toLowerCase())
            ? category.name
            : null
        return (
          <li key={line.key}>
            {line.rest ? (
              <span className="cat-badge round none" aria-hidden="true">
                <CardIcon />
              </span>
            ) : (
              <CategoryBadge category={category ?? null} shape="round" />
            )}
            <span className="line-text">
              <span className="name">{line.name}</span>
              <span className="detail">
                {[line.detail, named].filter(Boolean).join(' · ')}
              </span>
            </span>
            <span className="amount">{formatMoney(line.amount)}</span>
          </li>
        )
      })}
    </ul>
  )
}

/**
 * A bill's tile: the bank it was paid from (its logo, like the cards), cash,
 * or its category when that was not said.
 */
function BillTile({
  paidFrom,
  category,
}: {
  readonly paidFrom?: string | null
  readonly category: Category | null
}) {
  if (isBankKey(paidFrom)) return <BankLogo bank={paidFrom} className="xs" />
  if (paidFrom === CASH)
    return (
      <span className="cat-badge none" aria-hidden="true">
        <WalletIcon />
      </span>
    )
  return <CategoryBadge category={category} />
}

const KEPT_KEY = 'aerarium.sobraNaoUsar'

/** "Não usar": the hints set aside on this device, carry income → amount. */
function readKept(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(KEPT_KEY) ?? '{}') as Record<
      string,
      number
    >
  } catch {
    return {}
  }
}

/** "Agosto fechou com R$ X": the leftover changed after it was carried. */
export function CarryHintRow({
  hint: carryHint,
  onUse: onUseCarry,
}: {
  readonly hint: CarryHint | null
  readonly onUse: (hint: CarryHint) => void
}) {
  const { glass } = useLook()
  // "Não usar" hides the hint until the month before closes with another value.
  const [kept, setKept] = useState(readKept)
  if (!carryHint || kept[carryHint.income.id] === carryHint.available)
    return null
  const keep = (hint: CarryHint) => {
    const next = { ...kept, [hint.income.id]: hint.available }
    setKept(next)
    try {
      localStorage.setItem(KEPT_KEY, JSON.stringify(next))
    } catch {
      /* private mode: hidden until the page reloads */
    }
  }
  if (glass)
    // Which of the two is right, each button with its own value.
    return (
      <section className="ask-tile" aria-label="Sobra do mês passado">
        <p>
          <b>{monthName(carryHint.previous)} mudou depois</b>
          Agora sobra {formatMoney(carryHint.available)}, e aqui está{' '}
          {formatMoney(carryHint.income.amount)}. Qual vale?
        </p>
        <div>
          <button
            type="button"
            className="btn ghost"
            onClick={() => keep(carryHint)}
          >
            Deixar {formatMoney(carryHint.income.amount)}
          </button>
          <button
            type="button"
            className="btn primary"
            onClick={() => onUseCarry(carryHint)}
          >
            Usar {formatMoney(carryHint.available)}
          </button>
        </div>
      </section>
    )
  return (
    <div className="hint">
      <span>
        {monthName(carryHint.previous)} fechou com{' '}
        <b>{formatMoney(carryHint.available)}</b>.
      </span>
      <span className="hint-actions">
        <button type="button" className="quiet" onClick={() => keep(carryHint)}>
          Não usar
        </button>
        <button type="button" onClick={() => onUseCarry(carryHint)}>
          Usar esse valor
        </button>
      </span>
    </div>
  )
}

export function IncomesBlock({
  incomes,
  total,
  carryHint,
  onEdit,
  onDelete,
  onUseCarry,
}: {
  readonly incomes: readonly IncomeRow[]
  readonly total: Cents
  readonly carryHint: CarryHint | null
  readonly onEdit: (income: IncomeRow) => void
  readonly onDelete: (income: IncomeRow) => void
  readonly onUseCarry: (hint: CarryHint) => void
}) {
  return (
    <section className="block" aria-labelledby="entradas">
      <div className="block-head">
        <h2 id="entradas">Entradas</h2>
        <span className="sum pos">{formatMoney(total)}</span>
      </div>
      <ul className="rows">
        {incomes.map((income) => (
          <li className="row" key={income.id}>
            <button
              type="button"
              className="row-main"
              onClick={() => onEdit(income)}
            >
              <span className="desc">{income.description}</span>
              <span className={`val${income.amount ? '' : ' zero'}`}>
                {formatMoney(income.amount)}
              </span>
            </button>
            <TrashButton
              label={income.description}
              onClick={() => onDelete(income)}
            />
          </li>
        ))}
      </ul>
      <CarryHintRow hint={carryHint} onUse={onUseCarry} />
      {!incomes.length && (
        <p className="empty-hint">Nenhuma entrada ainda. {EMPTY}</p>
      )}
    </section>
  )
}

export function GroupHead({
  title,
  total,
}: {
  title: string
  /** Left out when it would repeat the block's total. */
  total?: Cents
}) {
  return (
    <div className="grp-h">
      <span>{title}</span>
      {total !== undefined && <b>{formatMoney(total)}</b>}
    </div>
  )
}

/** Saídas "Por tipo": cards, loose installments and bills. */
export function OutflowsByType({
  view,
  categories,
  otherPerson,
  onInvoice,
  onInvoicePaid,
  onInvoiceDelete,
  onLoosePaid,
  onLooseOpen,
  onBill,
  onBillPaid,
  onBillDelete,
}: {
  readonly view: {
    readonly cards: readonly CardOutflow[]
    readonly loose: readonly LooseOutflow[]
    readonly bills: readonly BillRow[]
    readonly paidCount: number
    readonly outflowCount: number
    readonly subtotals: { cards: Cents; loose: Cents; bills: Cents }
    readonly balance: { readonly outflows: Cents; readonly unpaid: Cents }
  }
  readonly categories: readonly Category[]
  /** Who else uses the cards: their part shows on each invoice. */
  readonly otherPerson?: string | null
  readonly onInvoice: (item: CardOutflow) => void
  readonly onInvoicePaid: (item: CardOutflow, paid: boolean) => void
  readonly onInvoiceDelete: (item: CardOutflow) => void
  readonly onLoosePaid: (item: LooseOutflow, paid: boolean) => void
  readonly onLooseOpen: (item: LooseOutflow) => void
  readonly onBill: (bill: BillRow) => void
  readonly onBillPaid: (bill: BillRow, paid: boolean) => void
  readonly onBillDelete: (bill: BillRow) => void
}) {
  const { cards, loose, bills } = view
  // One invoice open at a time, showing what it holds.
  const [open, setOpen] = useState<string | null>(null)
  const category = (id: string | null | undefined) =>
    categories.find((item) => item.id === id) ?? null
  return (
    <div aria-label="Por tipo" role="group">
      {cards.length > 0 && (
        <>
          <GroupHead title="Cartões" total={view.subtotals.cards} />
          <ul className="rows">
            {cards.map((item) => (
              <li
                className={`row card-line${item.invoice.paid ? ' paid' : ''}`}
                key={item.invoice.id}
              >
                <CheckButton
                  checked={item.invoice.paid}
                  label={`fatura ${item.card.name}`}
                  onChange={(paid) => onInvoicePaid(item, paid)}
                />
                <button
                  type="button"
                  className="row-main card-row"
                  onClick={() => onInvoice(item)}
                >
                  <CardArt card={item.card} size="xs" />
                  <span className="card-body">
                    <span className="card-name">{item.card.name}</span>
                    <span className={`val${item.total ? '' : ' zero'}`}>
                      {formatMoney(item.total)}
                    </span>
                    {(item.estimated ||
                      item.note ||
                      (otherPerson && item.other > 0) ||
                      item.people.length > 0) && (
                      <span className="card-sub">
                        {item.estimated && (
                          <span className="est">estimada</span>
                        )}
                        {otherPerson && item.other > 0 && (
                          <span className="who">
                            {otherPerson} {formatMoney(item.other)}
                          </span>
                        )}
                        {item.people.map((part) => (
                          <span className="who" key={part.name}>
                            {part.name} {formatMoney(part.amount)}
                          </span>
                        ))}
                        {item.note && <span className="note">{item.note}</span>}
                      </span>
                    )}
                  </span>
                </button>
                {item.lines.length > 0 ? (
                  <button
                    type="button"
                    className="expand"
                    aria-expanded={open === item.invoice.id}
                    aria-controls={`fatura-${item.invoice.id}`}
                    aria-label={`O que tem na fatura ${item.card.name}`}
                    onClick={() =>
                      setOpen(open === item.invoice.id ? null : item.invoice.id)
                    }
                  >
                    <ChevronDownIcon />
                  </button>
                ) : (
                  <span className="expand-space" />
                )}
                <TrashButton
                  label={`fatura ${item.card.name}`}
                  onClick={() => onInvoiceDelete(item)}
                />
                {open === item.invoice.id && (
                  <InvoiceLines
                    id={`fatura-${item.invoice.id}`}
                    lines={item.lines}
                    categories={categories}
                  />
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      {loose.length > 0 && (
        <>
          <GroupHead title="Parcelas" total={view.subtotals.loose} />
          <ul className="rows">
            {loose.map((item) => (
              <li
                className={`row${item.paid ? ' paid' : ''}`}
                key={item.plan.id}
              >
                <CheckButton
                  checked={item.paid}
                  label={item.plan.description}
                  onChange={(paid) => onLoosePaid(item, paid)}
                />
                <button
                  type="button"
                  className="row-main"
                  onClick={() => onLooseOpen(item)}
                >
                  <CategoryBadge category={category(item.plan.categoryId)} />
                  <span className="desc">
                    {item.plan.description}
                    <span className="sub">
                      {[
                        `${item.number}/${item.totalInstallments}`,
                        item.remaining ? `faltam ${item.remaining}` : 'quitado',
                        item.plan.note,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                  <span className="val">{formatMoney(item.amount)}</span>
                </button>
                <span className="trash-space" />
              </li>
            ))}
          </ul>
        </>
      )}

      {bills.length > 0 && (
        <>
          {(cards.length > 0 || loose.length > 0) && (
            <GroupHead title="Contas e outros" total={view.subtotals.bills} />
          )}
          <ul className="rows">
            {bills.map((bill) => (
              <li className={`row${bill.paid ? ' paid' : ''}`} key={bill.id}>
                <CheckButton
                  checked={bill.paid}
                  label={bill.description}
                  onChange={(paid) => onBillPaid(bill, paid)}
                />
                <button
                  type="button"
                  className="row-main"
                  onClick={() => onBill(bill)}
                >
                  <BillTile
                    paidFrom={bill.paidFrom}
                    category={category(bill.categoryId)}
                  />
                  <span className="desc">
                    {bill.description}
                    {(paidFromName(bill.paidFrom) || bill.autoDebitDay) && (
                      <span className="sub">
                        {[
                          // How it was paid, from where: the app does not
                          // ask Pix or boleto, a bank means one of them.
                          bill.autoDebitDay
                            ? `débito automático dia ${bill.autoDebitDay}`
                            : isBankKey(bill.paidFrom) && 'Pix ou boleto',
                          paidFromName(bill.paidFrom),
                          category(bill.categoryId)?.name,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    )}
                  </span>
                  <span className={`val${bill.amount ? '' : ' zero'}`}>
                    {formatMoney(bill.amount)}
                  </span>
                </button>
                <TrashButton
                  label={bill.description}
                  onClick={() => onBillDelete(bill)}
                />
              </li>
            ))}
          </ul>
        </>
      )}

      {view.outflowCount === 0 && (
        <p className="empty-hint">Nenhuma saída ainda. {EMPTY}</p>
      )}
    </div>
  )
}
