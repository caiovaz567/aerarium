import { describe, expect, it } from 'vitest'
import { month } from '../../domain/months'
import { categoryId, financeFixture } from '../../test/financeFixture'
import { sharedFixture } from '../../test/sharedFixture'
import { recentPurchases } from './recentPurchases'
import { joinNames, personCards, walletPeople } from './walletView'

const sep = month('2026-09')
describe('pessoas na carteira', () => {
  it('mostra quem deve e em quais cartões, mesmo com mais de um', () => {
    const people = walletPeople(sharedFixture(), sep)
    expect(
      people.map((item) => [
        item.name,
        item.owed,
        item.due,
        item.cards.map((card) => card.id),
      ]),
    ).toEqual([
      ['Pai', 13000, 13000, ['c1', 'c2']],
      ['Vini', 3000, 3000, ['c2']],
      ['Ana', 0, 0, []],
    ])
  })

  it('separa as compras de uma pessoa por cartão, a mais nova primeiro', () => {
    const { cards, loose, total } = personCards(sharedFixture(), sep, 'other')
    expect(total).toBe(13000)
    expect(loose).toEqual([])
    expect(
      cards.map((item) => [
        item.card.id,
        item.total,
        item.items.map((row) => row.id),
      ]),
    ).toEqual([
      ['c1', 6000, ['pai3', 'pai1']],
      ['c2', 7000, ['pai2']],
    ])
  })

  it('as contas de uma pessoa não entram nas de outra nem nas do dono', () => {
    const vini = personCards(sharedFixture(), sep, 'p1')
    expect(vini.cards.map((item) => item.items.map((row) => row.id))).toEqual([
      ['vini1'],
    ])
  })

  it('sem ninguém na lista, não há pessoas', () => {
    expect(walletPeople(financeFixture(), sep)).toEqual([])
  })

  it('junta os nomes como se fala', () => {
    expect(joinNames([])).toBe('')
    expect(joinNames(['Pai'])).toBe('Pai')
    expect(joinNames(['Pai', 'Vini'])).toBe('Pai e Vini')
    expect(joinNames(['Pai', 'Vini', 'Ana'])).toBe('Pai, Vini e Ana')
  })
})

describe('compras usadas há pouco', () => {
  it('só as do dono, uma por nome, com o cartão e a categoria', () => {
    const finance = sharedFixture()
    const recent = recentPurchases(finance, finance.cards)
    expect(recent[0]).toEqual({
      description: 'Uber',
      categoryId: categoryId('Transporte'),
      cardId: 'c1',
    })
    expect(recent.some((item) => item.description.startsWith('Compra'))).toBe(
      false,
    )
  })

  it('um cartão que não aceita lançamento não é sugerido', () => {
    const finance = sharedFixture()
    expect(recentPurchases(finance, [])[0]?.cardId).toBeNull()
  })
})
