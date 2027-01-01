import { describe, expect, it } from 'vitest'
import {
  awayText,
  chargedIn,
  daysBetween,
  dueDate,
  dueText,
  invoiceDates,
  invoiceMonthForCard,
  limitUse,
  movedSubscriptions,
  subscriptionFirstMonth,
} from './cardDates'
import { fixedCardAmounts } from './invoices'
import { cents } from './money'
import { addMonths, isoDate, month } from './months'

describe('datas do cartão', () => {
  it('vencimento: no mês da fatura; na convenção do dono, no mês seguinte', () => {
    expect(dueDate(month('2026-10'), 9)).toBe('2026-10-09')
    expect(dueDate(month('2027-02'), 31)).toBe('2027-02-28')
    expect(dueDate(month('2026-09'), 9, true)).toBe('2026-10-09')
    expect(dueDate(month('2027-01'), 31, true)).toBe('2027-02-28')
  })

  it('dias entre datas e o texto do vencimento', () => {
    const today = isoDate('2026-09-29')
    expect(daysBetween(today, isoDate('2026-10-09'))).toBe(10)
    expect(dueText(isoDate('2026-10-09'), today)).toBe('faltam 10 dias')
    expect(dueText(isoDate('2026-09-30'), today)).toBe('vence amanhã')
    expect(dueText(today, today)).toBe('vence hoje')
    expect(dueText(isoDate('2026-09-28'), today)).toBe('venceu ontem')
    expect(dueText(isoDate('2026-09-26'), today)).toBe('venceu há 3 dias')
  })

  it('quanto falta, ou há quanto tempo foi', () => {
    const today = isoDate('2027-01-01')
    expect(awayText(isoDate('2027-01-10'), today)).toBe('em 9 dias')
    expect(awayText(isoDate('2027-01-02'), today)).toBe('amanhã')
    expect(awayText(today, today)).toBe('hoje')
    expect(awayText(isoDate('2026-12-31'), today)).toBe('ontem')
    expect(awayText(isoDate('2026-12-28'), today)).toBe('há 4 dias')
  })

  it('quando a fatura fecha e quando vence', () => {
    const dates = (
      closingDay: number | null,
      dueDay: number | null,
      next = true,
    ) => invoiceDates({ closingDay, dueDay }, month('2026-12'), next)
    // The owner's convention: due the month after, and it closes right before.
    expect(dates(25, 4)).toEqual({ closes: '2026-12-25', due: '2027-01-04' })
    expect(dates(3, 10)).toEqual({ closes: '2027-01-03', due: '2027-01-10' })
    // Everyone else: due in its own month, unless it only closes after that.
    expect(dates(3, 10, false)).toEqual({
      closes: '2026-12-03',
      due: '2026-12-10',
    })
    expect(dates(25, 4, false)).toEqual({
      closes: '2026-12-25',
      due: '2027-01-04',
    })
    // Only one of the days, or none.
    expect(dates(25, null)).toEqual({ closes: '2026-12-25', due: null })
    expect(dates(null, 4)).toEqual({ closes: null, due: '2027-01-04' })
    expect(dates(null, null)).toEqual({ closes: null, due: null })
  })

  it('o fechamento mostrado é o que separa as compras, em qualquer combinação', () => {
    for (const next of [true, false])
      for (let closingDay = 1; closingDay <= 28; closingDay++)
        for (const dueDay of [null, 1, 4, 10, 17, 28, 31]) {
          const target = month('2026-12')
          const card = { closingDay, dueDay }
          const { closes, due } = invoiceDates(card, target, next)
          // The closing day itself is already the next one.
          expect(invoiceMonthForCard(closes!, card, next)).toBe(
            addMonths(target, 1),
          )
          const before = new Date(
            Date.parse(`${closes}T12:00:00Z`) - 86_400_000,
          )
          expect(
            invoiceMonthForCard(
              isoDate(before.toISOString().slice(0, 10)),
              card,
              next,
            ),
          ).toBe(target)
          if (due) expect(due > closes!).toBe(true)
        }
  })

  it('limite usado', () => {
    expect(limitUse(cents(1_000_00), cents(250_00))).toEqual({
      used: 750_00,
      share: 0.75,
    })
    expect(limitUse(cents(1_000_00), cents(1_200_00))).toEqual({
      used: 0,
      share: 0,
    })
    expect(limitUse(cents(0), cents(0)).share).toBe(0)
    expect(limitUse(cents(100), cents(-50)).share).toBe(1)
  })

  it('mês da fatura, para todo mundo: depois do fechamento, a seguinte', () => {
    const day = isoDate('2026-09-20')
    expect(invoiceMonthForCard(day, { closingDay: null })).toBe('2026-09')
    expect(invoiceMonthForCard(day, { closingDay: 10, dueDay: 17 })).toBe(
      '2026-10',
    )
    expect(invoiceMonthForCard(day, { closingDay: 28 })).toBe('2026-09')
  })

  it('mês da fatura, convenção do dono: o mês antes do vencimento', () => {
    const day = isoDate('2026-09-20')
    const card = (closingDay: number | null, dueDay?: number | null) =>
      invoiceMonthForCard(day, { closingDay, dueDay }, true)
    expect(card(null)).toBe('2026-09')
    // Closes on the 10th: the bill closes 10/10, due 17/10, September's.
    expect(card(10, 17)).toBe('2026-09')
    // Before closing: closes 10/09, due 17/09, August's.
    expect(
      invoiceMonthForCard(
        isoDate('2026-09-05'),
        { closingDay: 10, dueDay: 17 },
        true,
      ),
    ).toBe('2026-08')
    // Closes on the 28th, due on the 5th: closes 28/09, due 05/10, September's.
    expect(card(28, 5)).toBe('2026-09')
    // No due day: a week after closing (28 + 7 is next month).
    expect(card(28, null)).toBe('2026-09')
    expect(card(10)).toBe('2026-09')
  })
})

describe('assinatura com data de início', () => {
  const revolut = { id: 'rev', closingDay: 25, dueDay: 5 }
  const sub = (startedOn: string | null, firstMonth: string | null) => ({
    id: 's',
    cardId: 'rev',
    amount: cents(2990),
    active: true,
    startedOn: startedOn ? isoDate(startedOn) : null,
    firstMonth: firstMonth ? month(firstMonth) : null,
  })

  it('começou depois do fechamento: entra na fatura seguinte', () => {
    expect(subscriptionFirstMonth(isoDate('2026-09-29'), revolut)).toBe(
      '2026-10',
    )
    expect(subscriptionFirstMonth(isoDate('2026-09-20'), revolut)).toBe(
      '2026-09',
    )
    // The owner's convention (a bill due the month after it closes).
    expect(subscriptionFirstMonth(isoDate('2026-09-29'), revolut, true)).toBe(
      '2026-10',
    )
    // Off a card: its own month. No date: every month.
    expect(subscriptionFirstMonth(isoDate('2026-09-29'), null)).toBe('2026-09')
    expect(subscriptionFirstMonth(null, revolut)).toBeNull()
  })

  it('só conta a partir do primeiro mês; sem data, em todos', () => {
    const started = sub('2026-09-29', '2026-10')
    expect(chargedIn(started, month('2026-09'))).toBe(false)
    expect(chargedIn(started, month('2026-10'))).toBe(true)
    expect(chargedIn(sub(null, null), month('2020-01'))).toBe(true)
    expect(chargedIn({ ...started, active: false }, month('2026-11'))).toBe(
      false,
    )
    const context = {
      plans: [],
      payments: [],
      expenses: [],
      subscriptions: [started],
    }
    expect(
      fixedCardAmounts('rev', month('2026-09'), context).subscriptionsAmount,
    ).toBe(0)
    expect(
      fixedCardAmounts('rev', month('2026-10'), context).subscriptionsAmount,
    ).toBe(2990)
  })

  it('mudar o fechamento do cartão move o primeiro mês', () => {
    // Saved before the card had a closing day: its own month.
    const saved = sub('2026-09-29', '2026-09')
    const others = [sub(null, null), { ...saved, id: 'outro', cardId: 'nu' }]
    expect(movedSubscriptions([saved, ...others], revolut)).toEqual([
      { ...saved, firstMonth: '2026-10' },
    ])
    expect(
      movedSubscriptions([{ ...saved, firstMonth: month('2026-10') }], revolut),
    ).toEqual([])
  })
})
