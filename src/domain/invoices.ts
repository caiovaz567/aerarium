import { chargedIn } from './cardDates'
import { installmentSchedule } from './installments'
import { cents, formatMoney, nonNegative, sumMoney, type Cents } from './money'
import { isoDate, month, type ISODate, type Month } from './months'
import type { InstallmentPayment, Invoice, InvoiceContext } from './types'

export function fixedCardAmounts(
  cardId: string,
  target: Month,
  context: InvoiceContext,
) {
  month(target)
  return {
    installmentsAmount: sumMoney(
      context.plans
        .filter((plan) => plan.cardId === cardId)
        .flatMap((plan) => installmentSchedule(plan, context.payments))
        .filter((item) => item.month === target)
        .map((item) => item.amount),
    ),
    subscriptionsAmount: sumMoney(
      context.subscriptions
        .filter((item) => item.cardId === cardId && chargedIn(item, target))
        .map((item) => nonNegative(item.amount)),
    ),
  }
}

/**
 * An invoice is a guess only until its month starts: from then on it is what
 * was launched, paid or not.
 */
export function isEstimate(invoice: Invoice, current: Month) {
  return invoice.estimated && !invoice.paid && invoice.month > current
}

/** Whether the bank total gives the other person the rest of this month's invoice. */
export function bankFillsOther(target: Month, context: InvoiceContext) {
  return Boolean(
    context.otherPerson &&
    context.otherBankUntil &&
    target < context.otherBankUntil,
  )
}

/** What each person in the owner's list has in this invoice. */
export function peopleParts(invoice: Invoice, context: InvoiceContext) {
  const rows = [
    ...context.plans
      .filter((plan) => plan.cardId === invoice.cardId && plan.personId)
      .flatMap((plan) =>
        installmentSchedule(plan, context.payments)
          .filter((item) => item.month === invoice.month)
          .map((item) => ({ personId: plan.personId!, amount: item.amount })),
      ),
    ...context.expenses
      .filter((item) => item.invoiceId === invoice.id && item.personId)
      .map((item) => ({
        personId: item.personId!,
        amount: nonNegative(item.amount),
      })),
  ]
  return [...new Set(rows.map((row) => row.personId))].map((personId) => ({
    personId,
    amount: sumMoney(
      rows.filter((row) => row.personId === personId).map((row) => row.amount),
    ),
  }))
}

export function invoiceTotals(invoice: Invoice, context: InvoiceContext) {
  const fixed = fixedCardAmounts(invoice.cardId, invoice.month, context)
  const expensesAmount = sumMoney(
    context.expenses
      .filter((item) => item.invoiceId === invoice.id)
      .map((item) => nonNegative(item.amount)),
  )
  const otherAmount = nonNegative(invoice.otherAmount)
  const calculatedTotal = sumMoney([
    ...Object.values(fixed),
    expensesAmount,
    otherAmount,
  ])
  if (invoice.paid && (invoice.closedTotal === null || invoice.paidOn === null))
    throw new RangeError('Fatura paga precisa de total congelado e data.')
  const total = invoice.paid
    ? nonNegative(invoice.closedTotal!)
    : calculatedTotal
  // The owner launches what is theirs ("outros" included); what the other
  // person bought is marked. The owner's part is the rest.
  const marked = sumMoney([
    ...context.plans
      .filter((plan) => plan.cardId === invoice.cardId && plan.forOther)
      .flatMap((plan) => installmentSchedule(plan, context.payments))
      .filter((item) => item.month === invoice.month)
      .map((item) => item.amount),
    ...context.expenses
      .filter((item) => item.invoiceId === invoice.id && item.forOther)
      .map((item) => nonNegative(item.amount)),
  ])
  const people = peopleParts(invoice, context)
  const peopleShare = sumMoney(people.map((item) => item.amount))
  const mine = cents(Math.max(0, total - marked - peopleShare))
  // Before otherBankUntil (owner only), the bank's total has everything, so
  // the other person's part is all of it that is not the owner's.
  const bank = bankTotalOf(invoice)
  const otherShare =
    bankFillsOther(invoice.month, context) && bank != null
      ? cents(Math.max(marked, bank - mine - peopleShare))
      : marked
  return {
    ...fixed,
    expensesAmount,
    otherAmount,
    calculatedTotal,
    total,
    otherShare,
    peopleShare,
    people,
    mine,
  }
}

/** The bank's total that counts: the one set by hand, else the bank's. */
export const bankTotalOf = (
  invoice: Pick<Invoice, 'bankTotal' | 'bankTotalManual'>,
): Cents | null => invoice.bankTotalManual ?? invoice.bankTotal ?? null

/**
 * How far what was launched in an invoice is from the bank's total. Above it,
 * something is counted twice or belongs to another month; below it, something
 * is missing, unless the other person keeps the rest of this invoice (then
 * what was not launched is theirs). Null without a bank total or when it
 * matches.
 */
export function bankGap(invoice: Invoice, context: InvoiceContext) {
  const bank = bankTotalOf(invoice)
  if (bank == null) return null
  const gap = invoiceTotals(invoice, context).calculatedTotal - bank
  if (gap === 0 || (gap < 0 && bankFillsOther(invoice.month, context)))
    return null
  return cents(gap)
}

export function setInvoiceOther(invoice: Invoice, otherAmount: Cents): Invoice {
  return { ...invoice, otherAmount: nonNegative(otherAmount), estimated: false }
}

export function setInvoiceTotal(
  invoice: Invoice,
  total: Cents,
  context: InvoiceContext,
): Invoice {
  nonNegative(total)
  const parts = invoiceTotals(invoice, context)
  const fixed = sumMoney([
    parts.installmentsAmount,
    parts.subscriptionsAmount,
    parts.expensesAmount,
  ])
  if (total < fixed)
    throw new RangeError(
      `O total não pode ser menor que parcelas + assinaturas + gastos lançados (${formatMoney(fixed)}).`,
    )
  return setInvoiceOther(invoice, cents(total - fixed))
}

/** Returns an optimistic state; persistence must still let the DB trigger freeze. */
export function setInvoicePaid(
  invoice: Invoice,
  paid: boolean,
  date: ISODate,
  context: InvoiceContext,
): { invoice: Invoice; payments: readonly InstallmentPayment[] } {
  isoDate(date)
  if (!paid)
    return {
      invoice: { ...invoice, paid: false, paidOn: null, closedTotal: null },
      payments: context.payments.filter(
        (item) => !(item.source === 'invoice' && item.invoiceId === invoice.id),
      ),
    }
  const updated: Invoice = invoice.paid
    ? { ...invoice }
    : {
        ...invoice,
        paid: true,
        paidOn: date,
        closedTotal: invoiceTotals(invoice, context).calculatedTotal,
      }
  invoiceTotals(updated, context)
  const added: InstallmentPayment[] = context.plans
    .filter((plan) => plan.cardId === invoice.cardId)
    .flatMap((plan) => installmentSchedule(plan, context.payments))
    .filter((item) => item.month === invoice.month && !item.paid)
    .map((item) => ({
      planId: item.planId,
      month: item.month,
      paidOn: updated.paidOn!,
      source: 'invoice',
      invoiceId: invoice.id,
    }))
  return { invoice: updated, payments: [...context.payments, ...added] }
}
