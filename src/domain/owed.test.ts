import { describe, expect, it } from 'vitest'
import { cents } from './money'
import { isoDate, month } from './months'
import { monthStands, monthToPay, owedAround, type OwedMonth } from './owed'

const list = (...rows: [string, number][]): OwedMonth[] =>
  rows.map(([ref, due]) => ({
    ref: month(ref),
    owed: cents(due + 100),
    due: cents(due),
  }))
const open = list(
  ['2026-09', 503],
  ['2026-10', 0],
  ['2026-11', 2681],
  ['2026-12', 8967],
  ['2027-01', 5399],
)

describe('o mês que aparece primeiro pra quem deve', () => {
  it('é o mês de hoje, mesmo com sobra antiga', () => {
    expect(monthToPay(open, isoDate('2026-12-31'))).toBe('2026-12')
    expect(monthToPay(open, isoDate('2027-01-11'))).toBe('2027-01')
  })

  it('nos primeiros dias ainda é a fatura que está vencendo', () => {
    expect(monthToPay(open, isoDate('2027-01-02'))).toBe('2026-12')
    const paid = list(['2026-12', 0], ['2027-01', 5399])
    expect(monthToPay(paid, isoDate('2027-01-02'))).toBe('2027-01')
  })

  it('mês em dia: o atrasado, depois o próximo, depois hoje mesmo', () => {
    const today = isoDate('2026-12-20')
    expect(monthToPay(list(['2026-09', 5], ['2026-11', 7]), today)).toBe(
      '2026-11',
    )
    expect(monthToPay(list(['2027-02', 5], ['2027-03', 7]), today)).toBe(
      '2027-02',
    )
    expect(monthToPay([], today)).toBe('2026-12')
  })

  it('diz em que pé está cada mês', () => {
    const says = open.map((item) => monthStands(item, month('2026-12')))
    expect(says).toEqual([
      'ficou aberto',
      'pago',
      'ficou aberto',
      'esse mês',
      'vem aí',
    ])
  })

  it('separa o que ficou, o que vem e a soma', () => {
    const around = owedAround(open, month('2026-12'))
    expect(around.before.map((item) => item.ref)).toEqual([
      '2026-09',
      '2026-11',
    ])
    expect(around.after.map((item) => item.ref)).toEqual(['2027-01'])
    expect(around.total).toBe(503 + 2681 + 8967 + 5399)
  })
})
