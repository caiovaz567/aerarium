import {
  bankInvoiceMonth,
  bankMoment,
  bankText,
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
  /** The bank did not say the bill: placed by the closing dates. */
  readonly byDate: boolean
  readonly launched: Launched | null
}

export interface BillComparison {
  readonly lines: readonly BillLine[]
  /** In this invoice of the app, but not at the bank. */
  readonly onlyInApp: readonly Launched[]
  readonly purchases: Cents
  readonly refunds: Cents
  /** The closed bill minus its lines; null while there is no closed bill. */
  readonly difference: Cents | null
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

export function compareBill(
  state: BillState,
  bank: {
    readonly account: BankAccount
    readonly transactions: readonly BankTransaction[]
    readonly bills: readonly BankBill[]
    /** The closed bill of this month, when there is one. */
    readonly total: Cents | null
  },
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

  const lines = bank.transactions
    .filter(
      (item) =>
        item.accountId === bank.account.pluggyAccountId &&
        bankInvoiceMonth(
          item,
          bank.account,
          bank.bills,
          card,
          state.dueNextMonth,
        ) === month,
    )
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((item) => {
      const name = bankText(item.description)
      return {
        id: item.id,
        name,
        day: bankMoment(item.date).day,
        amount: item.amount,
        kind: (item.amount > 0
          ? 'purchase'
          : PAYMENT.test(normalizeText(name))
            ? 'payment'
            : 'refund') as BillLine['kind'],
        installmentNumber: item.installmentNumber,
        totalInstallments: item.totalInstallments,
        byDate: !bank.bills.some((bill) => bill.id === item.billId),
      }
    })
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

  const purchases = sumMoney(
    lines.filter((item) => item.kind === 'purchase').map((item) => item.amount),
  )
  const refunds = cents(
    -sumMoney(
      lines.filter((item) => item.kind === 'refund').map((item) => item.amount),
    ),
  )
  return {
    lines: lines.map((line) => ({
      ...line,
      launched: found.get(line.id) ?? null,
    })),
    onlyInApp: [...inMonth, ...installments, ...subscriptions].filter(
      (item) => !used.has(item),
    ),
    purchases,
    refunds,
    difference:
      bank.total === null ? null : cents(bank.total - purchases + refunds),
  }
}
