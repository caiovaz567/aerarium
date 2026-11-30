import { useEffect } from 'react'
import type { Finance } from '../../data/finance'
import { ops } from '../../data/financeOps'
import { today, useFinanceOp } from '../../data/useFinance'
import { autoDebitsDue } from '../../domain/autoDebit'
import type { ShowToast } from '../../ui/toastContext'

const DONE_KEY = 'aerarium.debitosFeitos'
// Without storage (private mode), the session still remembers.
let fallback: string[] = []

/** What this device already paid by itself: never twice, even after Desfazer. */
function done(): string[] {
  try {
    return JSON.parse(localStorage.getItem(DONE_KEY) ?? '[]') as string[]
  } catch {
    return fallback
  }
}
function remember(keys: readonly string[]) {
  const all = [...done(), ...keys].slice(-300)
  fallback = all
  try {
    localStorage.setItem(DONE_KEY, JSON.stringify(all))
  } catch {
    /* kept for this session */
  }
}

/**
 * Automatic debits: when the app is open on or after their day, bills with a
 * day and invoices of cards in automatic debit are marked paid by themselves,
 * on that day, with Desfazer. Once each per device.
 */
export function useAutoDebit(finance: Finance | undefined, toast: ShowToast) {
  const run = useFinanceOp()
  useEffect(() => {
    if (!finance) return
    const due = autoDebitsDue(finance, today())
    const seen = new Set(done())
    const bills = due.bills
      .filter((item) => !seen.has(`conta:${item.id}`))
      .map((item) => ({
        on: item.on,
        row: finance.bills.find((bill) => bill.id === item.id)!,
      }))
    const invoices = due.invoices
      .filter((item) => !seen.has(`fatura:${item.id}`))
      .map((item) => ({
        on: item.on,
        row: finance.invoices.find((invoice) => invoice.id === item.id)!,
      }))
    if (!bills.length && !invoices.length) return
    remember([
      ...bills.map((item) => `conta:${item.row.id}`),
      ...invoices.map((item) => `fatura:${item.row.id}`),
    ])
    const pay = (paid: boolean) => {
      for (const { row, on } of bills) run(ops.billPaid(row, paid, on))
      for (const { row, on } of invoices) run(ops.invoicePaid(row, paid, on))
    }
    pay(true)
    const names = [
      ...bills.map((item) => item.row.description),
      ...invoices.map(
        (item) =>
          `fatura ${finance.cards.find((card) => card.id === item.row.cardId)?.name ?? ''}`,
      ),
    ]
    toast(
      `Débito automático: ${names.join(', ')} ${names.length > 1 ? 'pagos' : 'pago'}`,
      { label: 'Desfazer', onClick: () => pay(false) },
    )
  }, [finance, run, toast])
}
