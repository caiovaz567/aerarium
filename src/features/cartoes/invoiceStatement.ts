import type { Finance, InvoiceRow } from '../../data/finance'
import { chargedIn } from '../../domain/cardDates'
import { installmentSchedule } from '../../domain/installments'
import {
  bankFillsOther,
  bankGap,
  bankTotalOf,
  invoiceTotals,
} from '../../domain/invoices'
import { cents, toDecimal, type Cents } from '../../domain/money'
import { dateBR, type ISODate } from '../../domain/months'
import { ME, OTHER, whoOf } from '../../domain/people'

export interface StatementRow {
  readonly key: string
  /** The day of a purchase; none for what comes every month. */
  readonly date: ISODate | null
  readonly description: string
  readonly detail: string
  readonly who: string
  readonly amount: Cents
  /** When it was bought, for what has the time. */
  readonly at?: string | null
}

/**
 * The whole invoice the way the bank lists it: every purchase, installment and
 * subscription on it, whoever it is from, to put side by side with the bank's.
 */
export function invoiceStatement(finance: Finance, invoice: InvoiceRow) {
  const nameOf = (row: { forOther?: boolean; personId?: string | null }) => {
    const who = whoOf(row)
    if (who === ME) return 'Você'
    if (who === OTHER) return finance.otherPerson ?? 'Outra pessoa'
    return (
      finance.people?.find((item) => item.id === who)?.name ?? 'Outra pessoa'
    )
  }
  const purchases: StatementRow[] = finance.expenses
    .filter((item) => item.invoiceId === invoice.id)
    .sort(
      (a, b) =>
        a.spentOn.localeCompare(b.spentOn) ||
        (a.occurredAt ?? '').localeCompare(b.occurredAt ?? ''),
    )
    .map((item) => ({
      key: item.id,
      date: item.spentOn,
      description: item.description,
      detail: '',
      who: nameOf(item),
      amount: item.amount,
      at: item.occurredAt ?? null,
    }))
  const monthly: StatementRow[] = [
    ...finance.plans
      .filter((plan) => plan.cardId === invoice.cardId)
      .flatMap((plan) =>
        installmentSchedule(plan, finance.payments)
          .filter((item) => item.month === invoice.month)
          .map((item) => ({
            key: `${plan.id}:${item.number}`,
            date: null,
            description: plan.description,
            detail: `parcela ${item.number}/${item.totalInstallments}`,
            who: nameOf(plan),
            amount: item.amount,
            at: plan.occurredAt ?? null,
          })),
      ),
    ...finance.subscriptions
      .filter(
        (item) =>
          item.cardId === invoice.cardId && chargedIn(item, invoice.month),
      )
      .map((item) => ({
        key: item.id,
        date: null,
        description: item.name,
        detail: 'assinatura',
        who: 'Você',
        amount: item.amount,
      })),
    ...(invoice.otherAmount > 0
      ? [
          {
            key: 'outros',
            date: null,
            description: 'Outros gastos',
            detail: 'não detalhados',
            who: 'Você',
            amount: invoice.otherAmount,
          },
        ]
      : []),
  ]
  const launched = invoiceTotals(invoice, finance).calculatedTotal
  const bank = bankTotalOf(invoice)
  // What the other person keeps without it being launched: the rest of the
  // bank's total.
  const rest =
    bank !== null &&
    bank > launched &&
    bankFillsOther(invoice.month, finance) &&
    finance.otherPerson
      ? [
          {
            key: 'resto',
            date: null,
            description: 'Resto da fatura',
            detail: 'sem lançar',
            who: finance.otherPerson,
            amount: cents(bank - launched),
          },
        ]
      : []
  return {
    purchases,
    monthly: [...monthly, ...rest],
    launched,
    bank,
    gap: bankGap(invoice, finance),
  }
}

// A text cell that starts like a formula is kept as text in a spreadsheet.
const cell = (value: string) => {
  const text = /^[=+\-@]/.test(value) ? `'${value}` : value
  return /[;"\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

/** The statement as a spreadsheet file (CSV that Excel opens in Portuguese). */
export function statementCsv(statement: ReturnType<typeof invoiceStatement>) {
  const rows = [...statement.purchases, ...statement.monthly].map((row) => [
    row.date ? dateBR(row.date) : 'todo mês',
    cell(row.description),
    cell(row.detail),
    cell(row.who),
    toDecimal(row.amount).replace('.', ','),
  ])
  const total = (label: string, value: Cents | null) =>
    value === null
      ? []
      : [['', label, '', '', toDecimal(value).replace('.', ',')]]
  return (
    '﻿' +
    [
      ['Data', 'Descrição', 'Detalhe', 'De quem', 'Valor'],
      ...rows,
      ...total('Lançado', statement.launched),
      ...total('Total no banco', statement.bank),
    ]
      .map((line) => line.join(';'))
      .join('\r\n')
  )
}
