import { describe, expect, it } from 'vitest'
import { emptyData } from './__fixtures__/seed'
import { lentTo, monthBalance, personBalance } from './balance'
import { monthOutflowItems, type CategoryData } from './categories'
import { cents, sumMoney } from './money'
import { isoDate, month } from './months'
import { newMonthDraft } from './newMonth'
import { ME, OTHER } from './people'
import type { Bill, FinancialData } from './types'

const dec = month('2026-12')
const bill = (id: string, amount: number, more: Partial<Bill> = {}) => ({
  id,
  month: dec,
  description: id,
  amount: cents(amount),
  paid: true,
  paidOn: isoDate('2026-12-10'),
  sortOrder: 0,
  ...more,
})
const data = (...bills: ReturnType<typeof bill>[]): FinancialData => ({
  ...emptyData(),
  incomes: [
    {
      month: dec,
      description: 'Salário',
      amount: cents(100000),
      kind: 'normal',
      sortOrder: 0,
    },
  ],
  bills,
})

describe('Pix feito por outra pessoa', () => {
  const forDad = { forOther: true } as const

  it('sai do saldo na hora e fica no "te deve"', () => {
    const month = monthBalance(dec, data(bill('pix', 10000, forDad)))
    expect(month.available).toBe(90000)
    expect(month.outflows).toBe(10000)
    expect(month).toMatchObject({ otherOwed: 10000, otherDue: 10000 })
  })

  it('devolvido, o saldo volta e a dívida acaba, mas fica na história', () => {
    const back = { ...forDad, paidBackOn: isoDate('2026-12-20') }
    const month = monthBalance(dec, data(bill('pix', 10000, back)))
    expect(month.available).toBe(100000)
    expect(month).toMatchObject({ otherOwed: 10000, otherDue: 0 })
  })

  it('cada Pix é um: devolver um não devolve o outro', () => {
    const month = monthBalance(
      dec,
      data(
        bill('um', 10000, { ...forDad, paidBackOn: isoDate('2026-12-20') }),
        bill('dois', 2500, forDad),
      ),
    )
    expect(month.available).toBe(97500)
    expect(month.otherDue).toBe(2500)
  })

  it('de alguém da lista, só conta pra ela', () => {
    const all = data(bill('pix', 4000, { personId: 'vini' }), bill('luz', 1000))
    expect(personBalance(dec, all, 'vini')).toEqual({ owed: 4000, due: 4000 })
    expect(personBalance(dec, all, 'ana')).toEqual({ owed: 0, due: 0 })
    expect(monthBalance(dec, all)).toMatchObject({
      available: 95000,
      otherOwed: 0,
      otherDue: 0,
    })
    // The owner's own bills are nobody's debt.
    expect(lentTo(dec, all, ME)).toEqual({ owed: 0, due: 0 })
  })

  it('nas listas: some das saídas do dono quando volta, fica nas da pessoa', () => {
    const all = data(
      bill('luz', 1000),
      bill('aberto', 2000, forDad),
      bill('voltou', 3000, { ...forDad, paidBackOn: isoDate('2026-12-20') }),
    )
    const ids = (seen: object) =>
      monthOutflowItems(dec, seen as CategoryData).map((item) => item.id)
    expect(ids(all)).toEqual(['luz', 'aberto'])
    expect(
      sumMoney(
        monthOutflowItems(dec, all as CategoryData).map((i) => i.amount),
      ),
    ).toBe(monthBalance(dec, all).outflows)
    expect(ids({ ...all, viewAs: 'other' })).toEqual(['aberto', 'voltou'])
    expect(ids({ ...all, viewPerson: 'vini' })).toEqual([])
    expect(lentTo(dec, all, OTHER)).toEqual({ owed: 5000, due: 2000 })
  })

  it('não é copiado pro mês seguinte', () => {
    const all = data(bill('luz', 1000), bill('pix', 2000, forDad))
    const next = newMonthDraft(
      {
        target: month('2027-01'),
        previous: dec,
        cardIds: [],
        copy: true,
        carryover: true,
      },
      all,
    )
    expect(next.bills.map((item) => item.description)).toEqual(['luz'])
    // What was left is what is really there: without the Pix.
    expect(next.incomes.at(-1)!.amount).toBe(97000)
  })
})
