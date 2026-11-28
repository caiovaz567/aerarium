import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Finance } from '../../data/finance'
import { cents } from '../../domain/money'
import { month } from '../../domain/months'
import { fakeSupabase } from '../../test/fakeSupabase'
import { financeFixture } from '../../test/financeFixture'
import { renderApp } from '../../test/renderApp'
import { invoiceStatement, statementCsv } from './invoiceStatement'

const fake = vi.hoisted(() => ({
  current: null as ReturnType<
    typeof import('../../test/fakeSupabase').fakeSupabase
  > | null,
}))
vi.mock('../../data/supabase', () => ({
  supabase: () => fake.current!.client,
}))

// "Today" is 15/09/2026, so September is the current month.
beforeEach(() => {
  fake.current = fakeSupabase()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-09-15T12:00:00-03:00'))
})
afterEach(() => vi.useRealTimers())

const spaced = (value: string | null | undefined) => value?.replace(/\s/g, ' ')
// The Nubank invoice of September: 442,92 launched (Uber 12,00, Notebook
// 120,00, Streaming 39,90 and 271,02 of "outros").
const withBank = (bankTotal: number, base: Finance = financeFixture()) => ({
  ...base,
  otherPerson: 'Pai',
  otherBankUntil: month('2026-10'),
  invoices: base.invoices.map((item) =>
    item.id === 'v9a' ? { ...item, bankTotal: cents(bankTotal) } : item,
  ),
})
const september = (finance: Finance) =>
  finance.invoices.find((item) => item.id === 'v9a')!

describe('a fatura completa, como o banco lista', () => {
  it('compras por dia, depois o que vem todo mês, com de quem é', () => {
    const base = financeFixture()
    const finance = {
      ...base,
      otherPerson: 'Pai',
      people: [{ id: 'vini', name: 'Vini' }],
      expenses: [
        ...base.expenses,
        {
          id: 'do-pai',
          invoiceId: 'v9a',
          description: 'Mercado',
          amount: cents(1000),
          spentOn: '2026-09-01' as never,
          categoryId: null,
          forOther: true,
        },
        {
          id: 'do-vini',
          invoiceId: 'v9a',
          description: 'Lanche',
          amount: cents(500),
          spentOn: '2026-09-02' as never,
          categoryId: null,
          personId: 'vini',
        },
      ],
    }
    const statement = invoiceStatement(finance, september(finance))
    expect(
      statement.purchases.map((row) => [row.description, row.who]),
    ).toEqual([
      ['Mercado', 'Pai'],
      ['Lanche', 'Vini'],
      ['Uber', 'Você'],
    ])
    expect(
      statement.monthly.map((row) => [row.description, row.detail]),
    ).toEqual([
      ['Notebook', 'parcela 2/10'],
      ['Streaming', 'assinatura'],
      ['Outros gastos', 'não detalhados'],
    ])
    expect(statement.launched).toBe(45792)
    expect(statement.bank).toBeNull()
    expect(statement.gap).toBeNull()
  })

  it('o resto do banco aparece como do Pai, sem diferença', () => {
    const finance = withBank(50000)
    const statement = invoiceStatement(finance, september(finance))
    expect(statement.monthly.at(-1)).toMatchObject({
      description: 'Resto da fatura',
      who: 'Pai',
      amount: 5708,
    })
    expect(statement.gap).toBeNull()
  })

  it('lançado a mais: mostra quanto passa', () => {
    const finance = withBank(40000)
    expect(invoiceStatement(finance, september(finance)).gap).toBe(4292)
  })

  it('planilha: separada por ponto e vírgula, vírgula nos centavos', () => {
    const base = withBank(40000)
    const finance = {
      ...base,
      expenses: base.expenses.map((item) =>
        item.description === 'Uber'
          ? { ...item, description: '=Uber; "centro"' }
          : item,
      ),
    }
    const lines = statementCsv(
      invoiceStatement(finance, september(finance)),
    ).split('\r\n')
    expect(lines[0]).toBe('﻿Data;Descrição;Detalhe;De quem;Valor')
    // A text that looks like a formula stays text.
    expect(lines[1]).toBe(`03/09/2026;"'=Uber; ""centro""";;Você;12,00`)
    expect(lines).toContain('todo mês;Notebook;parcela 2/10;Você;120,00')
    expect(lines.at(-2)).toBe(';Lançado;;;442,92')
    expect(lines.at(-1)).toBe(';Total no banco;;;400,00')
  })
})

describe('no cartão', () => {
  const hero = () =>
    spaced(screen.getByRole('region', { name: /^Fatura de/ }).textContent)

  it('avisa quando o lançado passa do banco', () => {
    renderApp('/cartoes?mes=2026-09', undefined, withBank(40000))
    expect(hero()).toContain('O lançado passa do banco em R$ 42,92.')
  })

  it('sem diferença, não avisa', () => {
    renderApp('/cartoes?mes=2026-09', undefined, withBank(50000))
    expect(hero()).not.toContain('passa do banco')
  })

  it('abre a fatura completa e baixa a planilha', () => {
    const create = vi.fn(() => 'blob:fatura')
    const revoke = vi.fn()
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke })
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {})
    renderApp('/cartoes?mes=2026-09', undefined, withBank(40000))
    fireEvent.click(screen.getByRole('button', { name: 'Ver fatura completa' }))
    const dialog = screen.getByRole('dialog', {
      name: 'Fatura Nubank Teste · setembro',
    })
    expect(spaced(dialog.textContent)).toContain(
      'Total no bancoR$ 400,00LançadoR$ 442,92',
    )
    expect(within(dialog).getByRole('status')).toHaveTextContent(
      'passa do banco em R$ 42,92',
    )
    expect(
      within(within(dialog).getByRole('region', { name: 'Compras' })).getByText(
        'Uber',
      ),
    ).toBeVisible()
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Baixar planilha' }),
    )
    expect(create).toHaveBeenCalledTimes(1)
    expect(click).toHaveBeenCalledTimes(1)
    expect(revoke).toHaveBeenCalledWith('blob:fatura')
    click.mockRestore()
  })
})
