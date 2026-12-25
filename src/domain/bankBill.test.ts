import { describe, expect, it } from 'vitest'
import { plan } from './__fixtures__/seed'
import type { BankTransaction } from './bank'
import {
  compareBill,
  hideDocuments,
  openBillMonth,
  type BillState,
} from './bankBill'
import { cents } from './money'
import { isoDate, month } from './months'

const DEC = month('2026-12')
const card = { id: 'card', closingDay: 20, dueDay: 27 }
const account = {
  pluggyAccountId: 'acc',
  cardId: 'card',
  dueDate: isoDate('2026-12-27'),
  closeDate: isoDate('2026-12-20'),
}
const bill = {
  id: 'bill-dec',
  accountId: 'acc',
  dueDate: isoDate('2026-12-27'),
  total: cents(50000),
}
const tx = (
  id: string,
  amount: number,
  day: string,
  extra: Partial<BankTransaction> = {},
): BankTransaction => ({
  id,
  accountId: 'acc',
  description: id,
  amount: cents(amount),
  date: `${day}T15:00:00Z`,
  installmentNumber: null,
  totalInstallments: null,
  billId: null,
  ...extra,
})
const expense = (
  id: string,
  amount: number,
  day: string,
  extra: Partial<BillState['expenses'][number]> = {},
) => ({
  id,
  invoiceId: 'dec',
  description: id,
  amount: cents(amount),
  spentOn: isoDate(day),
  ...extra,
})
const state = (overrides: Partial<BillState> = {}): BillState => ({
  card,
  invoices: [
    { id: 'dec', cardId: 'card', month: DEC },
    { id: 'nov', cardId: 'card', month: month('2026-11') },
    { id: 'jun', cardId: 'card', month: month('2026-06') },
    { id: 'other', cardId: 'other', month: DEC },
  ],
  expenses: [],
  plans: [],
  payments: [],
  subscriptions: [],
  ...overrides,
})
const compare = (
  app: Partial<BillState>,
  transactions: BankTransaction[],
  total: number | null = null,
) =>
  compareBill(
    state(app),
    {
      account,
      transactions,
      bills: total === null ? [] : [{ ...bill, total: cents(total) }],
    },
    DEC,
  )

describe('fatura do banco contra o que foi lançado', () => {
  it('só as compras daquele cartão e daquele mês, em ordem', () => {
    const list = [
      tx('depois', 100, '2026-12-10'),
      tx('antes', 100, '2026-12-01'),
      tx('mes que vem', 100, '2026-12-22'),
      tx('mes passado', 100, '2026-11-10'),
      tx('outra conta', 100, '2026-12-10', { accountId: 'x' }),
      // The bank's own bill wins over the date.
      tx('pela fatura', 100, '2026-10-02', { billId: 'bill-dec' }),
    ]
    const result = compare({}, list, 300)
    expect(result.lines.map((line) => [line.id, line.placedBy])).toEqual([
      ['pela fatura', 'bank'],
      ['antes', 'date'],
      ['depois', 'date'],
    ])
    expect(result.bill?.id).toBe('bill-dec')
    expect(result.lines.every((line) => line.launched === null)).toBe(true)
  })

  it('casa com o que foi lançado, cada um uma vez só', () => {
    const result = compare(
      {
        expenses: [
          expense('mercado', 5000, '2026-12-03'),
          expense('do pai', 7000, '2026-12-05', { forOther: true }),
          expense('dia errado', 900, '2026-12-01'),
          expense('ligado', 1, '2026-12-01', { externalId: 'ja veio' }),
          expense('na fatura de novembro', 1500, '2026-12-08', {
            invoiceId: 'nov',
          }),
          expense('velho', 1600, '2026-12-08', { invoiceId: 'jun' }),
          expense('outro cartao', 1700, '2026-12-08', { invoiceId: 'other' }),
          expense('so no app', 4200, '2026-12-09'),
        ],
      },
      [
        tx('ja veio', 333, '2026-12-01'),
        tx('SUPERMERCADO', 5000, '2026-12-04'),
        tx('SUPERMERCADO de novo', 5000, '2026-12-04'),
        tx('LOJA', 7000, '2026-12-05'),
        tx('PADARIA', 900, '2026-12-15'),
        tx('POSTO', 1500, '2026-12-08'),
        tx('BAR', 1600, '2026-12-08'),
        tx('CAFE', 1700, '2026-12-08'),
      ],
    )
    expect(
      Object.fromEntries(
        result.lines.map((line) => [
          line.id,
          line.launched && [line.launched.id, line.launched.who],
        ]),
      ),
    ).toEqual({
      'ja veio': ['ligado', 'me'],
      SUPERMERCADO: ['mercado', 'me'],
      'SUPERMERCADO de novo': null,
      LOJA: ['do pai', 'other'],
      PADARIA: ['dia errado', 'me'],
      POSTO: ['na fatura de novembro', 'me'],
      BAR: null,
      CAFE: null,
    })
    expect(
      result.lines.find((line) => line.id === 'POSTO')?.launched?.month,
    ).toBe('2026-11')
    expect(result.onlyInApp.map((item) => item.id)).toEqual(['so no app'])
  })

  it('parcelas e assinaturas também contam como lançadas', () => {
    const result = compare(
      {
        plans: [
          plan({ id: 'tv', firstMonth: month('2026-11') }),
          plan({
            id: 'sem numero',
            installmentAmount: cents(3000),
            firstMonth: DEC,
          }),
          plan({ id: 'fora', cardId: null, firstMonth: DEC }),
          plan({
            id: 'so no app',
            installmentAmount: cents(8800),
            firstMonth: DEC,
          }),
        ],
        subscriptions: [
          {
            id: 'musica',
            cardId: 'card',
            name: 'Spotify',
            amount: cents(2190),
            active: true,
          },
          {
            id: 'filme',
            cardId: 'card',
            name: 'Netflix',
            amount: cents(4000),
            active: true,
          },
          {
            id: 'cancelada',
            cardId: 'card',
            name: 'Velha',
            amount: cents(100),
            active: false,
          },
        ],
      },
      [
        tx('TV', 10004, '2026-12-02', {
          installmentNumber: 2,
          totalInstallments: 10,
        }),
        tx('LOJA PARC', 3000, '2026-12-02'),
        tx('EBN SPOTIFY', 2350, '2026-12-03'),
        tx('ASSINATURA', 4000, '2026-12-03'),
      ],
    )
    expect(result.lines.map((line) => line.launched?.id)).toEqual([
      'tv',
      'sem numero',
      'musica',
      'filme',
    ])
    expect(result.onlyInApp.map((item) => item.id)).toEqual(['so no app'])
  })

  it('soma, estorno, pagamento e o que falta pro total fechado', () => {
    const lines = [
      tx('compra', 48000, '2026-12-02'),
      tx('Estorno loja', -1000, '2026-12-03'),
      tx('Pagamento recebido', -90000, '2026-12-04'),
    ]
    const closed = compare({}, lines, 50000)
    expect(closed.lines.map((line) => line.kind)).toEqual([
      'purchase',
      'refund',
      'payment',
    ])
    expect(closed).toMatchObject({
      purchases: 48000,
      refunds: 1000,
      difference: 3000,
    })
    expect(compare({}, lines).difference).toBeNull()
  })

  describe('parcelas com data fora do fechamento', () => {
    const part = (id: string, amount: number, day: string, number: number) =>
      tx(id, amount, day, { installmentNumber: number, totalInstallments: 7 })
    const list = [
      tx('mercado', 10000, '2026-12-10'),
      // Dated on the due date, after the closing.
      part('IPAD 04/07', 41666, '2026-12-27', 4),
      part('IPAD 05/07', 41666, '2027-01-27', 5),
      // Dated when it was bought: the third is in December.
      part('CURSO 03/07', 14500, '2026-10-05', 3),
      // Bought after the closing: next bill, first installment or not split.
      part('SOFA 01/07', 100, '2026-12-22', 1),
      tx('padaria', 100, '2026-12-22'),
    ]
    const names = (result: ReturnType<typeof compare>) =>
      result.lines.map((line) => [line.id, line.placedBy])

    it('entram na fatura fechada e fecham o total', () => {
      const result = compare(
        {
          plans: [
            plan({
              id: 'ipad',
              installmentAmount: cents(41666),
              totalInstallments: 7,
              firstMonth: month('2026-09'),
            }),
          ],
        },
        list,
        66166,
      )
      expect(names(result)).toEqual([
        ['CURSO 03/07', 'installment'],
        ['mercado', 'date'],
        ['IPAD 04/07', 'installment'],
      ])
      expect(result.difference).toBe(0)
      expect(result.lines[2]!.launched?.id).toBe('ipad')
    })

    it('saem da fatura seguinte, pra não aparecer duas vezes', () => {
      const next = compareBill(
        state(),
        {
          account: {
            ...account,
            dueDate: isoDate('2027-01-27'),
            closeDate: null,
          },
          transactions: list,
          bills: [{ ...bill, total: cents(66166) }],
        },
        month('2027-01'),
      )
      expect(names(next)).toEqual([
        ['SOFA 01/07', 'date'],
        ['padaria', 'date'],
      ])
      expect(next.bill).toBeNull()
    })

    it('nunca passam do total, nem repetem a mesma compra', () => {
      const result = compare(
        {},
        [...list, part('CURSO 02/07', 14500, '2026-12-12', 2)],
        10000 + 14500 + 41665,
      )
      expect(names(result)).toEqual([
        ['mercado', 'date'],
        ['CURSO 02/07', 'date'],
      ])
      expect(result.difference).toBe(41665)
    })

    it('sem total fechado, só a data decide', () => {
      expect(names(compare({}, list))).toEqual([['mercado', 'date']])
    })
  })

  describe('parcelas que o banco ainda não mandou', () => {
    // As PicPay did: November came whole, December without its installments.
    const nov = { ...bill, id: 'bill-nov', dueDate: isoDate('2026-11-27') }
    const part = (name: string, amount: number, number: number, of: number) =>
      tx(name, amount, '2026-11-09', {
        installmentNumber: number,
        totalInstallments: of,
        billId: 'bill-nov',
      })
    const november = [
      part('SHOPEE PARC 07/12', 41666, 7, 12),
      part('CURSO 04/10', 14500, 4, 10),
      part('ACABOU 02/02', 900, 2, 2),
      tx('a vista', 700, '2026-11-08', { billId: 'bill-nov' }),
      tx('estorno', -700, '2026-11-08', { billId: 'bill-nov' }),
    ]
    const see = (
      ref: string,
      transactions: BankTransaction[],
      app: Partial<BillState> = {},
    ) =>
      compareBill(
        state(app),
        {
          account,
          transactions,
          bills: [nov, { ...bill, total: cents(70000) }],
        },
        month(ref),
      )

    it('saem da fatura anterior e explicam a diferença, sem entrar na soma', () => {
      const result = see(
        '2026-12',
        [...november, tx('mercado', 13000, '2026-12-10')],
        {
          plans: [
            plan({
              id: 'ipad',
              installmentAmount: cents(41666),
              totalInstallments: 7,
              firstMonth: month('2026-09'),
            }),
          ],
        },
      )
      expect(
        result.expected.map((item) => [
          item.name,
          item.number,
          item.totalInstallments,
          item.launched?.id ?? null,
        ]),
      ).toEqual([
        ['SHOPEE', 8, 12, 'ipad'],
        ['CURSO', 5, 10, null],
      ])
      expect(result).toMatchObject({
        purchases: 13000,
        difference: 57000,
        unexplained: 57000 - 41666 - 14500,
      })
      expect(result.lines).toHaveLength(1)
      expect(result.onlyInApp).toEqual([])
    })

    it('cada compra uma vez, mesmo repetida ou com outro nome em outubro', () => {
      const oct = { ...bill, id: 'bill-oct', dueDate: isoDate('2026-10-27') }
      const october = (
        id: string,
        name: string,
        amount: number,
        number: number,
        of: number,
      ) =>
        tx(id, amount, '2026-10-09', {
          description: name,
          installmentNumber: number,
          totalInstallments: of,
          billId: 'bill-oct',
        })
      const result = compareBill(
        state(),
        {
          account,
          transactions: [
            ...november,
            // No number: taken as the first one.
            tx('SEM NUMERO', 3000, '2026-11-08', {
              totalInstallments: 3,
              billId: 'bill-nov',
            }),
            // Twice in October, as PicPay did.
            october('a', 'CURSO 03/10', 14500, 3, 10),
            october('b', 'CURSO 03/10', 14500, 3, 10),
            october('c', 'SHP*LOJA DO IPAD', 41666, 6, 12),
            // Not in November at all: still owed.
            october('d', 'SUMIU 01/05', 2000, 1, 5),
          ],
          bills: [oct, nov, { ...bill, total: cents(70000) }],
        },
        DEC,
      )
      expect(result.expected.map((item) => [item.name, item.number])).toEqual([
        ['SHOPEE', 8],
        ['CURSO', 5],
        ['SEM NUMERO', 2],
        ['SUMIU', 3],
      ])
    })

    it('a que já chegou não é esperada; a fatura aberta conta duas adiante', () => {
      const sent = tx('SHOPEE PARC 08/12', 41670, '2026-12-09', {
        installmentNumber: 8,
        totalInstallments: 12,
      })
      const december = see('2026-12', [...november, sent])
      expect(december.expected.map((item) => item.name)).toEqual(['CURSO'])
      const january = see('2027-01', [...november, sent])
      expect(january.expected.map((item) => [item.name, item.number])).toEqual([
        ['SHOPEE', 9],
        ['CURSO', 6],
      ])
      expect(january.unexplained).toBeNull()
    })
  })

  it('a fatura aberta sai do vencimento do banco, ou do fechamento', () => {
    const today = isoDate('2026-12-21')
    expect(openBillMonth(account, card, today)).toBe('2026-12')
    expect(openBillMonth(account, card, today, true)).toBe('2026-11')
    expect(openBillMonth({ dueDate: null }, card, today)).toBe('2027-01')
  })

  it('CPF, CNPJ e número de cartão nunca aparecem', () => {
    for (const secret of [
      '123.456.789-09',
      '12345678909',
      '12.345.678/0001-95',
      '12345678000195',
      '5162 9999 8888 5580',
      '5162999988885580',
    ]) {
      const text = hideDocuments(`PIX ${secret} LOJA`)
      expect(text).toBe('PIX [número oculto] LOJA')
    }
    expect(hideDocuments('LOJA 24H 03/10 R 1500')).toBe('LOJA 24H 03/10 R 1500')
  })
})
