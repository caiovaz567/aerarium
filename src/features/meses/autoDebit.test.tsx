import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Finance } from '../../data/finance'
import { fakeSupabase } from '../../test/fakeSupabase'
import { financeFixture } from '../../test/financeFixture'
import { renderApp } from '../../test/renderApp'

const fake = vi.hoisted(() => ({
  current: null as ReturnType<
    typeof import('../../test/fakeSupabase').fakeSupabase
  > | null,
}))
vi.mock('../../data/supabase', () => ({
  supabase: () => fake.current!.client,
}))

// "Today" is 15/09/2026.
beforeEach(() => {
  fake.current = fakeSupabase()
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-09-15T12:00:00-03:00'))
})
afterEach(() => {
  vi.useRealTimers()
  localStorage.clear()
})

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))
const writes = () => fake.current!.calls.filter((call) => call.op !== 'select')
const spaced = (value: string | null | undefined) => value?.replace(/\s/g, ' ')

// "Conta de luz" (b9a) is unpaid in September.
const withDebit = (day: number, extra: Partial<Finance> = {}): Finance => {
  const base = financeFixture()
  return {
    ...base,
    bills: base.bills.map((item) =>
      item.id === 'b9a'
        ? { ...item, autoDebitDay: day, paidFrom: 'santander' }
        : item,
    ),
    ...extra,
  }
}

describe('débito automático acontecendo', () => {
  it('chegou o dia: a conta fica paga nesse dia, com Desfazer', async () => {
    renderApp('/meses/2026-09', undefined, withDebit(10))
    await settle()
    expect(spaced(document.querySelector('.app-toast')?.textContent)).toContain(
      'Débito automático: Conta de luz pago',
    )
    await waitFor(() =>
      expect(writes()).toContainEqual(
        expect.objectContaining({
          table: 'bills',
          op: 'update',
          payload: { paid: true, paid_on: '2026-09-10' },
        }),
      ),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }))
    await waitFor(() =>
      expect(writes().at(-1)).toMatchObject({
        table: 'bills',
        payload: { paid: false, paid_on: null },
      }),
    )
  })

  it('antes do dia, nada; e uma vez só por aparelho', async () => {
    renderApp('/meses/2026-09', undefined, withDebit(20))
    await settle()
    expect(writes()).toEqual([])
    localStorage.setItem(
      'aerarium.debitosFeitos',
      JSON.stringify(['conta:b9a']),
    )
    renderApp('/meses/2026-09', undefined, withDebit(10))
    await settle()
    expect(writes()).toEqual([])
  })

  it('cartão em débito automático: a fatura fica paga no vencimento', async () => {
    const base = financeFixture()
    renderApp('/meses/2026-09', undefined, {
      ...base,
      cards: base.cards.map((card) =>
        card.id === 'c1' ? { ...card, dueDay: 12, autoDebit: true } : card,
      ),
    })
    await settle()
    await waitFor(() =>
      expect(writes()).toContainEqual(
        expect.objectContaining({
          table: 'invoices',
          op: 'update',
          payload: expect.objectContaining({
            paid: true,
            paid_on: '2026-09-12',
          }),
        }),
      ),
    )
    expect(spaced(document.querySelector('.app-toast')?.textContent)).toContain(
      'fatura Nubank Teste',
    )
  })

  it('a conta mostra que é débito automático', async () => {
    renderApp('/meses/2026-09', undefined, withDebit(20))
    await settle()
    expect(
      screen.getByRole('button', { name: /^Conta de luz/ }),
    ).toHaveTextContent('débito automático dia 20')
  })
})

describe('ligar o débito automático', () => {
  it('na conta: dia de 1 a 31, e salva o dia', async () => {
    renderApp('/meses/2026-09')
    fireEvent.click(screen.getByRole('button', { name: /^Conta de luz/ }))
    const dialog = screen.getByRole('dialog', { name: 'Editar conta' })
    fireEvent.click(within(dialog).getByLabelText(/Débito automático/))
    fireEvent.change(within(dialog).getByLabelText('Dia do débito'), {
      target: { value: '40' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('1 a 31')
    fireEvent.change(within(dialog).getByLabelText('Dia do débito'), {
      target: { value: '25' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }))
    await waitFor(() =>
      expect(writes()[0]).toMatchObject({
        table: 'bills',
        op: 'update',
        payload: expect.objectContaining({ auto_debit_day: 25 }),
      }),
    )
  })

  it('no cartão: precisa do vencimento, e salva', async () => {
    renderApp('/cartoes?mes=2026-09')
    fireEvent.click(screen.getAllByRole('button', { name: /^Editar/ })[0]!)
    const dialog = screen.getByRole('dialog', { name: 'Editar cartão' })
    fireEvent.click(
      within(dialog).getByLabelText(/Fatura em débito automático/),
    )
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'coloca o dia de vencimento',
    )
    fireEvent.change(within(dialog).getByLabelText(/Dia de vencimento/), {
      target: { value: '12' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }))
    await waitFor(() =>
      expect(writes()[0]).toMatchObject({
        table: 'cards',
        payload: expect.objectContaining({ auto_debit: true, due_day: 12 }),
      }),
    )
  })
})

describe('Pai pagou, cartão por cartão', () => {
  const withDad = () => {
    const base = financeFixture()
    return {
      ...base,
      otherPerson: 'Pai',
      expenses: base.expenses.map((item) =>
        item.invoiceId === 'v9a' ? { ...item, forOther: true } : item,
      ),
    }
  }

  it('marca a parte de um cartão, e desmarca', async () => {
    localStorage.setItem('aerarium.perfil', 'other')
    renderApp('/meses/2026-09', undefined, withDad())
    const byType = screen.getByRole('group', { name: 'Por tipo' })
    const check = within(byType).getByRole('button', {
      name: 'Marcar como pago: parte no Nubank Teste',
    })
    fireEvent.click(check)
    await settle()
    await waitFor(() =>
      expect(writes()[0]).toMatchObject({
        table: 'incomes',
        op: 'insert',
        payload: expect.objectContaining({
          kind: 'from_other',
          description: 'Pai pagou Nubank Teste',
          invoice_id: 'v9a',
        }),
      }),
    )
    const paid = within(byType).getByRole('button', {
      name: 'Pago: parte no Nubank Teste',
    })
    expect(paid).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(paid)
    await waitFor(() =>
      expect(writes().at(-1)).toMatchObject({ table: 'incomes', op: 'delete' }),
    )
    expect(
      within(byType).getByRole('button', {
        name: 'Marcar como pago: parte no Nubank Teste',
      }),
    ).toHaveAttribute('aria-pressed', 'false')
  })
})
