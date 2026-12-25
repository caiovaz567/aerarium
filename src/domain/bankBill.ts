import {
  bankInvoiceMonth,
  bankMoment,
  bankText,
  billMonth,
  purchaseText,
  type BankAccount,
  type BankBill,
  type BankTransaction,
} from './bank'
import { invoiceMonthForCard, chargedIn } from './cardDates'
import { normalizeText } from './categories'
import { installmentSchedule } from './installments'
import { cents, sumMoney, type Cents } from './money'
import { addMonths, monthOf, type ISODate, type Month } from './months'
import { whoOf, type Who } from './people'
import type {
  InstallmentPayment,
  InstallmentPlan,
  InvoiceExpense,
  Subscription,
} from './types'

// One card's bill as the bank has it, purchase by purchase, against what was
// launched by hand in the app. Only for looking: nothing here is saved.

export interface BillState {
  readonly card: {
    readonly id: string
    readonly closingDay: number | null
    readonly dueDay?: number | null
  }
  readonly invoices: readonly {
    readonly id: string
    readonly cardId: string
    readonly month: Month
  }[]
  readonly expenses: readonly (InvoiceExpense & {
    readonly id: string
    readonly description: string
    readonly spentOn: ISODate
    readonly externalId?: string | null
  })[]
  readonly plans: readonly InstallmentPlan[]
  readonly payments: readonly InstallmentPayment[]
  readonly subscriptions: readonly (Subscription & { readonly name: string })[]
  readonly dueNextMonth?: boolean
}

/** Something launched in the app for this card. */
export interface Launched {
  readonly kind: 'expense' | 'installment' | 'subscription'
  readonly id: string
  readonly name: string
  readonly amount: Cents
  readonly who: Who
  /** The invoice it is in: another month than the bill's is worth a look. */
  readonly month: Month
  readonly day: ISODate | null
  readonly number: number | null
}

export interface BillLine {
  readonly id: string
  readonly name: string
  readonly day: ISODate
  readonly amount: Cents
  /** Payments of the bill are never a purchase, nor a refund. */
  readonly kind: 'purchase' | 'refund' | 'payment'
  readonly installmentNumber: number | null
  readonly totalInstallments: number | null
  /**
   * How it got in this bill: the bank said so, by the closing dates, or an
   * installment dated outside them that the closed total has room for.
   */
  readonly placedBy: 'bank' | 'date' | 'installment'
  readonly launched: Launched | null
}

/** The next installment of a purchase in the bill before, not sent yet. */
export interface ExpectedInstallment {
  readonly name: string
  readonly amount: Cents
  readonly number: number
  readonly totalInstallments: number
  readonly launched: Launched | null
}

export interface BillComparison {
  readonly lines: readonly BillLine[]
  /**
   * Some banks (PicPay) only send a bill's installments once it is due. Known
   * from the bill before; never part of the lines nor of the sums.
   */
  readonly expected: readonly ExpectedInstallment[]
  /** In this invoice of the app, but not at the bank. */
  readonly onlyInApp: readonly Launched[]
  readonly purchases: Cents
  readonly refunds: Cents
  /** The closed bill of this month, when there is one. */
  readonly bill: BankBill | null
  /** The closed bill minus its lines; null while there is no closed bill. */
  readonly difference: Cents | null
  /** What is still missing with the expected installments counted. */
  readonly unexplained: Cents | null
}

const SAME_DAYS = 3
const PAYMENT = /\b(pagamento|pagamentos|pagto|pgto|payment)\b/

const daysApart = (a: ISODate, b: ISODate) =>
  Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000

const sharesWord = (a: string, b: string) => {
  const words = new Set(normalizeText(a).split(' '))
  return normalizeText(b)
    .split(' ')
    .some((word) => word.length >= 3 && words.has(word))
}

/**
 * Card numbers, CPF and CNPJ that a bank may put in a purchase's name never
 * go out to an assistant.
 */
export function hideDocuments(text: string) {
  return text
    .replace(/(?:\d[ .-]?){12,18}\d/g, '[número oculto]')
    .replace(/\d{2}\.?\d{3}\.?\d{3}\/\d{4}-?\d{2}/g, '[número oculto]')
    .replace(/\d{3}\.?\d{3}\.?\d{3}-?\d{2}/g, '[número oculto]')
}

/** The invoice still open at the bank: by its due date, else by the closing. */
export function openBillMonth(
  account: Pick<BankAccount, 'dueDate'>,
  card: BillState['card'],
  today: ISODate,
  nextMonth = false,
): Month {
  if (!account.dueDate) return invoiceMonthForCard(today, card, nextMonth)
  const due = monthOf(account.dueDate)
  return nextMonth ? addMonths(due, -1) : due
}

interface BankSide {
  readonly account: BankAccount
  readonly transactions: readonly BankTransaction[]
  readonly bills: readonly BankBill[]
}
type Placed = {
  readonly item: BankTransaction
  readonly by: BillLine['placedBy']
}

const lineKind = (item: BankTransaction): BillLine['kind'] =>
  item.amount > 0
    ? 'purchase'
    : PAYMENT.test(normalizeText(item.description))
      ? 'payment'
      : 'refund'

type Part = Pick<
  BankTransaction,
  'description' | 'amount' | 'installmentNumber' | 'totalInstallments'
>
/** The same purchase in installments: only one of them goes in each bill. */
const samePlan = (a: Part, b: Part) =>
  a.totalInstallments === b.totalInstallments &&
  Math.abs(a.amount - b.amount) <= 10 &&
  normalizeText(purchaseText(a.description)) ===
    normalizeText(purchaseText(b.description))

/**
 * What is in the bill of `month`. The bank only names the bill of each line
 * once it is due; until then the date says. But an installment after the first
 * can be dated on the bill's due date (after the closing), or on the day of
 * the purchase, months before. Those go in the closed bill while its total has
 * room for them, one per purchase, and leave the bill after it.
 */
function placeLines(
  state: BillState,
  bank: BankSide,
  month: Month,
  back = 2,
): { readonly lines: Placed[]; readonly bill: BankBill | null } {
  const { card, dueNextMonth = false } = state
  const mine = bank.transactions.filter(
    (item) => item.accountId === bank.account.pluggyAccountId,
  )
  const named = (item: BankTransaction) =>
    bank.bills.some((bill) => bill.id === item.billId)
  const monthOfItem = (item: BankTransaction) =>
    bankInvoiceMonth(item, bank.account, bank.bills, card, dueNextMonth)
  const bill =
    bank.bills.find(
      (item) =>
        item.accountId === bank.account.pluggyAccountId &&
        billMonth(item.dueDate, dueNextMonth) === month,
    ) ?? null
  const before = new Set(
    back > 0
      ? placeLines(state, bank, addMonths(month, -1), back - 1)
          .lines.filter((line) => line.by === 'installment')
          .map((line) => line.item.id)
      : [],
  )
  const lines: Placed[] = mine
    .filter((item) => monthOfItem(item) === month && !before.has(item.id))
    .map((item) => ({ item, by: named(item) ? 'bank' : 'date' }))
  if (!bill) return { lines, bill }

  let room =
    bill.total -
    sumMoney(
      lines
        .filter((line) => lineKind(line.item) !== 'payment')
        .map((line) => line.item.amount),
    )
  const plans = lines
    .map((line) => line.item)
    .filter((item) => (item.totalInstallments ?? 1) > 1)
  const late = mine
    .filter((item) => {
      const number = item.installmentNumber ?? 1
      if (number < 2 || item.amount <= 0 || named(item)) return false
      const target = monthOfItem(item)
      const { day } = bankMoment(item.date)
      return (
        (target === addMonths(month, 1) &&
          monthOf(day) <= monthOf(bill.dueDate)) ||
        (target < month && addMonths(target, number - 1) === month)
      )
    })
    .sort((a, b) => a.installmentNumber! - b.installmentNumber!)
  for (const item of late) {
    if (item.amount > room || plans.some((other) => samePlan(item, other)))
      continue
    plans.push(item)
    room -= item.amount
    lines.push({ item, by: 'installment' })
  }
  return { lines, bill }
}

/**
 * The installments this bill should have: each purchase once, from the last
 * installment the bank sent in this bill or in the two before. An older bill
 * can list the same one twice, or under another name; the month the purchase
 * started, the count and the value tell it is the same.
 */
function expectedParts(state: BillState, bank: BankSide, month: Month): Part[] {
  const seen: { readonly item: Part; readonly start: Month }[] = []
  const expected: Part[] = []
  for (const ahead of [0, 1, 2]) {
    const sent = addMonths(month, -ahead)
    const parts = placeLines(state, bank, sent)
      .lines.map((line) => line.item)
      .filter((item) => item.amount > 0 && (item.totalInstallments ?? 1) > 1)
      .map((item) => ({
        item,
        start: addMonths(sent, 1 - (item.installmentNumber ?? 1)),
      }))
      .filter(
        ({ item, start }) =>
          !seen.some(
            (other) =>
              samePlan(item, other.item) ||
              (other.start === start &&
                other.item.totalInstallments === item.totalInstallments &&
                Math.abs(other.item.amount - item.amount) <= 10),
          ),
      )
    seen.push(...parts)
    if (ahead === 0) continue
    for (const { item } of parts) {
      const number = (item.installmentNumber ?? 1) + ahead
      if (number <= item.totalInstallments!)
        expected.push({ ...item, installmentNumber: number })
    }
  }
  return expected
}

export function compareBill(
  state: BillState,
  bank: BankSide,
  month: Month,
): BillComparison {
  const { card } = state
  const monthOfInvoice = new Map(
    state.invoices
      .filter((item) => item.cardId === card.id)
      .map((item) => [item.id, item.month]),
  )
  const near = [month, addMonths(month, -1), addMonths(month, 1)]
  const expenses: (Launched & { externalId: string | null })[] =
    state.expenses.flatMap((item) => {
      const ref = monthOfInvoice.get(item.invoiceId)
      if (!ref || !near.includes(ref)) return []
      return [
        {
          kind: 'expense' as const,
          id: item.id,
          name: item.description,
          amount: item.amount,
          who: whoOf(item),
          month: ref,
          day: item.spentOn,
          number: null,
          externalId: item.externalId ?? null,
        },
      ]
    })
  const installments: Launched[] = state.plans
    .filter((plan) => plan.cardId === card.id)
    .flatMap((plan) =>
      installmentSchedule(plan, state.payments)
        .filter((item) => item.month === month)
        .map((item) => ({
          kind: 'installment' as const,
          id: plan.id,
          name: plan.description,
          amount: item.amount,
          who: whoOf(plan),
          month,
          day: null,
          number: item.number,
        })),
    )
  const subscriptions: Launched[] = state.subscriptions
    .filter((item) => item.cardId === card.id && chargedIn(item, month))
    .map((item) => ({
      kind: 'subscription' as const,
      id: item.id,
      name: item.name,
      amount: item.amount,
      who: whoOf({}),
      month,
      day: null,
      number: null,
    }))

  const { lines: placed, bill } = placeLines(state, bank, month)
  const lines = placed
    .sort((a, b) => a.item.date.localeCompare(b.item.date))
    .map(({ item, by }) => ({
      id: item.id,
      name: bankText(item.description),
      day: bankMoment(item.date).day,
      amount: item.amount,
      kind: lineKind(item),
      installmentNumber: item.installmentNumber,
      totalInstallments: item.totalInstallments,
      placedBy: by,
    }))
  type Line = (typeof lines)[number]

  // The surest matches first, each launch used once.
  const used = new Set<Launched>()
  const found = new Map<string, Launched>()
  const inMonth = expenses.filter((item) => item.month === month)
  const others = expenses.filter((item) => item.month !== month)
  const free = <T extends Launched>(
    list: readonly T[],
    test: (item: T) => boolean,
  ) => list.find((item) => !used.has(item) && test(item))
  const sameDay = (line: Line) => (item: Launched) =>
    item.amount === line.amount && daysApart(item.day!, line.day) <= SAME_DAYS
  const passes: ((line: Line) => Launched | undefined)[] = [
    (line) => free(expenses, (item) => item.externalId === line.id),
    // Installments: the bank's cents can drift a little from the split.
    (line) =>
      (line.totalInstallments ?? 1) > 1
        ? free(
            installments,
            (item) =>
              item.number === line.installmentNumber &&
              Math.abs(item.amount - line.amount) <= 10,
          )
        : undefined,
    (line) => free(inMonth, sameDay(line)),
    (line) =>
      free(
        subscriptions,
        (item) =>
          item.amount === line.amount ||
          (sharesWord(item.name, line.name) &&
            Math.abs(item.amount - line.amount) <= item.amount * 0.1),
      ),
    (line) =>
      free(installments, (item) => Math.abs(item.amount - line.amount) <= 10),
    (line) => free(inMonth, (item) => item.amount === line.amount),
    (line) => free(others, sameDay(line)),
  ]
  for (const pass of passes)
    for (const line of lines) {
      if (line.kind !== 'purchase' || found.has(line.id)) continue
      const launched = pass(line)
      if (!launched) continue
      used.add(launched)
      found.set(line.id, launched)
    }

  // Then what the bank still has to send.
  const expected = expectedParts(state, bank, month).map((item) => {
    const launched =
      free(installments, (one) => Math.abs(one.amount - item.amount) <= 10) ??
      null
    if (launched) used.add(launched)
    return {
      name: purchaseText(bankText(item.description)),
      amount: item.amount,
      number: item.installmentNumber!,
      totalInstallments: item.totalInstallments!,
      launched,
    }
  })

  const purchases = sumMoney(
    lines.filter((item) => item.kind === 'purchase').map((item) => item.amount),
  )
  const refunds = cents(
    -sumMoney(
      lines.filter((item) => item.kind === 'refund').map((item) => item.amount),
    ),
  )
  const difference = bill ? cents(bill.total - purchases + refunds) : null
  return {
    lines: lines.map((line) => ({
      ...line,
      launched: found.get(line.id) ?? null,
    })),
    expected,
    onlyInApp: [...inMonth, ...installments, ...subscriptions].filter(
      (item) => !used.has(item),
    ),
    bill,
    purchases,
    refunds,
    difference,
    unexplained:
      difference === null
        ? null
        : cents(difference - sumMoney(expected.map((item) => item.amount))),
  }
}
