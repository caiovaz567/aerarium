import { installmentSchedule } from './installments'
import { invoiceTotals, peopleParts } from './invoices'
import { cents, nonNegative, sumMoney } from './money'
import { month, type Month } from './months'
import { isOut, isOwners, OTHER, whoOf, type Who } from './people'
import type { FinancialData } from './types'

/** What was sent back for one invoice: by the other person, or by someone in the list. */
export function invoicePaidBack(
  incomes: FinancialData['incomes'],
  invoiceId: string,
  personId: string | null = null,
) {
  return sumMoney(
    incomes
      .filter(
        (item) =>
          item.kind === 'from_other' &&
          item.invoiceId === invoiceId &&
          (item.personId ?? null) === personId,
      )
      .map((item) => item.amount),
  )
}

/** What someone owes of the Pix made for them in a month, and what of it is due. */
export function lentTo(target: Month, data: FinancialData, who: Who) {
  const bills = data.bills.filter(
    (item) => item.month === target && !isOwners(item) && whoOf(item) === who,
  )
  const sum = (list: typeof bills) =>
    sumMoney(list.map((item) => nonNegative(item.amount)))
  return {
    owed: sum(bills),
    due: sum(bills.filter((item) => !item.paidBackOn)),
  }
}

export function monthBalance(target: Month, data: FinancialData) {
  month(target)
  const incomes = sumMoney(
    data.incomes
      .filter((item) => item.month === target)
      // What the other person sends back only settles their part.
      .filter((item) => item.kind !== 'from_other')
      .map((item) =>
        item.kind === 'carryover'
          ? cents(item.amount)
          : nonNegative(item.amount),
      ),
  )
  const bills = data.bills
    // A Pix for someone else is out of the owner's money until it comes back.
    .filter((item) => item.month === target && isOut(item))
    .map((item) => ({ amount: nonNegative(item.amount), paid: item.paid }))
  const invoices = data.invoices
    .filter((item) => item.month === target)
    .map((item) => ({
      // Only the owner's part is theirs.
      amount: invoiceTotals(item, data).mine,
      paid: item.paid,
    }))
  const installments = data.plans
    .filter((item) => item.cardId === null && isOwners(item))
    .flatMap((plan) => installmentSchedule(plan, data.payments))
    .filter((item) => item.month === target)
  const outgoings = [...bills, ...invoices, ...installments]
  const outflows = sumMoney(outgoings.map((item) => item.amount))
  // The other person's part of the month, and what of it they have not sent
  // back yet (a reminder; it is not in the owner's numbers).
  const otherOwed = sumMoney([
    ...data.invoices
      .filter((item) => item.month === target)
      .map((item) => invoiceTotals(item, data).otherShare),
    ...data.plans
      .filter((plan) => plan.cardId === null && plan.forOther)
      .flatMap((plan) => installmentSchedule(plan, data.payments))
      .filter((item) => item.month === target)
      .map((item) => item.amount),
  ])
  const otherPaid = sumMoney(
    data.incomes
      .filter(
        (item) =>
          item.month === target && item.kind === 'from_other' && !item.personId,
      )
      .map((item) => nonNegative(item.amount)),
  )
  const lent = lentTo(target, data, OTHER)
  return {
    otherOwed: sumMoney([otherOwed, lent.owed]),
    // Each Pix says by itself whether it came back; the rest is a sum.
    otherDue: sumMoney([cents(Math.max(0, otherOwed - otherPaid)), lent.due]),
    incomes,
    outflows,
    available: sumMoney([incomes, cents(-outflows)]),
    unpaid: sumMoney(
      outgoings.filter((item) => !item.paid).map((item) => item.amount),
    ),
    committedRatio: incomes > 0 ? outflows / incomes : null,
  }
}

/** What someone in the owner's list owes this month, and what is still due. */
export function personBalance(
  target: Month,
  data: FinancialData,
  personId: string,
) {
  month(target)
  const owed = sumMoney([
    ...data.invoices
      .filter((item) => item.month === target)
      .flatMap((item) => peopleParts(item, data))
      .filter((item) => item.personId === personId)
      .map((item) => item.amount),
    ...data.plans
      .filter((plan) => plan.cardId === null && plan.personId === personId)
      .flatMap((plan) => installmentSchedule(plan, data.payments))
      .filter((item) => item.month === target)
      .map((item) => item.amount),
  ])
  const paid = sumMoney(
    data.incomes
      .filter(
        (item) =>
          item.month === target &&
          item.kind === 'from_other' &&
          item.personId === personId,
      )
      .map((item) => nonNegative(item.amount)),
  )
  const lent = lentTo(target, data, personId)
  return {
    owed: sumMoney([owed, lent.owed]),
    due: sumMoney([cents(Math.max(0, owed - paid)), lent.due]),
  }
}
