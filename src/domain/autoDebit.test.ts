import { describe, expect, it } from 'vitest'
import { autoDebitsDue } from './autoDebit'
import { isoDate, month } from './months'

const nov = month('2026-11')
const data = {
  bills: [
    { id: 'seguro', month: nov, paid: false, autoDebitDay: 10 },
    { id: 'luz', month: nov, paid: false, autoDebitDay: null },
    { id: 'pago', month: nov, paid: true, autoDebitDay: 5 },
    { id: 'fim', month: month('2026-02'), paid: false, autoDebitDay: 31 },
  ],
  invoices: [
    { id: 'santander', cardId: 'auto', month: nov, paid: false },
    { id: 'nubank', cardId: 'manual', month: nov, paid: false },
    { id: 'sem-dia', cardId: 'no-day', month: nov, paid: false },
  ],
  cards: [
    { id: 'auto', dueDay: 1, autoDebit: true },
    { id: 'manual', dueDay: 1, autoDebit: false },
    { id: 'no-day', dueDay: null, autoDebit: true },
  ],
}

describe('débito automático', () => {
  it('antes do dia, nada; no dia, a conta e a fatura do cartão', () => {
    expect(autoDebitsDue(data, isoDate('2026-11-09'))).toEqual({
      bills: [{ id: 'fim', on: '2026-02-28' }],
      invoices: [{ id: 'santander', on: '2026-11-01' }],
    })
    expect(autoDebitsDue(data, isoDate('2026-11-10')).bills).toContainEqual({
      id: 'seguro',
      on: '2026-11-10',
    })
  })

  it('nos meses do dono, o dia é no mês seguinte, como as faturas', () => {
    const owner = { ...data, dueNextMonth: true }
    expect(autoDebitsDue(owner, isoDate('2026-11-30'))).toEqual({
      bills: [{ id: 'fim', on: '2026-03-31' }],
      invoices: [],
    })
    expect(autoDebitsDue(owner, isoDate('2026-12-10'))).toEqual({
      bills: [
        { id: 'seguro', on: '2026-12-10' },
        { id: 'fim', on: '2026-03-31' },
      ],
      invoices: [{ id: 'santander', on: '2026-12-01' }],
    })
  })
})
