import { describe, expect, it } from 'vitest'
import { isoDate } from '../domain/months'
import { financeFixture } from '../test/financeFixture'
import { bankOps, planSync, type BankData } from './bank'
import type { Finance } from './finance'

const finance: Finance = { ...financeFixture(), bankAccounts: [] }
const card = finance.cards[0]!
const data: BankData = {
  items: [],
  accounts: [
    {
      id: 'new',
      itemId: 'item',
      name: card.name,
      number: null,
      closeDate: null,
      dueDate: null,
    },
  ],
  transactions: [
    {
      id: 't1',
      accountId: 'new',
      description: 'LOJA',
      amount: 50,
      date: '2026-09-20T12:00:00.000Z',
      installmentNumber: null,
      totalInstallments: null,
      billId: null,
    },
  ],
  bills: [],
}
const record = { externalId: 'old' } as Finance['bankRecords'][number]

describe('cartão novo do banco', () => {
  it('antes da primeira importação, é ligado pelo nome', () => {
    const after = bankOps
      .addAccounts({ ...finance, bankRecords: [] }, data)!
      .apply(finance)
    expect(after.bankAccounts[0]!.cardId).toBe(card.id)
  })

  it('depois dela, fica em "Não importar" e nenhuma compra entra', () => {
    const before = { ...finance, bankRecords: [record] }
    const after = bankOps.addAccounts(before, data)!.apply(before)
    expect(after.bankAccounts[0]!.cardId).toBeNull()
    const result = planSync(after, data, isoDate('2026-09-21'))
    expect(result.expenses).toEqual([])
    expect(result.plans).toEqual([])
    expect(result.bankTotals).toEqual([])
  })
})
