import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saveLook } from '../../app/look'
import { financeKey, type Finance } from '../../data/finance'
import { fakeSupabase } from '../../test/fakeSupabase'
import { renderApp as render } from '../../test/renderApp'
import { sharedFixture } from '../../test/sharedFixture'

// The glass looks: what someone owes on their home, and the owner's Pix key.
const fake = vi.hoisted(() => ({
  current: null as ReturnType<
    typeof import('../../test/fakeSupabase').fakeSupabase
  > | null,
  latest: null as (() => unknown) | null,
}))
vi.mock('../../data/supabase', () => ({
  supabase: () => fake.current!.client,
}))
vi.mock('../../data/finance', async (original) => ({
  ...(await original<typeof import('../../data/finance')>()),
  loadFinance: () => Promise.resolve(fake.latest!()),
}))
vi.mock('../banco/useBank', async (original) => ({
  ...(await original<typeof import('../banco/useBank')>()),
  useBankEnabled: () => true,
  useBankAutoSync: () => {},
}))

const KEY = 'aerarium.devo.recolhido'
beforeEach(() => {
  fake.current = fakeSupabase()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-09-15T12:00:00-03:00'))
  saveLook('paisagem')
})
afterEach(() => {
  vi.useRealTimers()
  localStorage.removeItem(KEY)
  localStorage.removeItem('aerarium.perfil')
  saveLook('atual')
})

function open(path: string, finance?: Finance) {
  const result = render(path, undefined, finance)
  fake.latest = () => result.client.getQueryData(financeKey('u1'))
  return result
}
const text = (node: Element) => node.textContent?.replace(/\s/g, ' ')
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

/** What "Caio" shares: one purchase in each of these months. */
const share = (...months: string[]) => ({
  owner_id: 'caio',
  owner_name: 'Caio',
  pix_key: 'caio@example.test',
  pix_bank: 'nubank',
  data: {
    cards: [
      { id: 'c1', name: 'Nubank', color: null, bank: 'nubank', sortOrder: 0 },
    ],
    expenses: months.map((month) => ({
      id: month,
      cardId: 'c1',
      month,
      description: `Mercado ${month}`,
      note: null,
      amount: '50.00',
      spentOn: `${month}-10`,
      occurredAt: null,
      categoryId: null,
    })),
  },
})

describe('"Você deve", na home de quem usa os cartões', () => {
  const owed = () => screen.findByRole('region', { name: 'Você deve ao Caio' })

  it('o mês de hoje na frente; o que ficou, o que vem e a soma, menores', async () => {
    fake.current!.tableResults.shares = [share('2026-08', '2026-09', '2026-10')]
    const writeText = vi.fn(() => Promise.resolve())
    Object.assign(navigator, { clipboard: { writeText } })
    open('/meses/2026-09')
    const block = await owed()
    // Only September in the big letters, never the sum.
    expect(text(within(block).getByRole('heading'))).toContain('em setembro')
    expect(text(block.querySelector('.big-money')!)).toContain('R$ 50,00')
    const rows = within(block).getAllByRole('listitem').map(text)
    expect(rows).toEqual([
      expect.stringContaining('caio@example.test'),
      expect.stringMatching(/^Agosto.*ficou aberto.*50,00/),
      expect.stringMatching(/^Outubro.*vem aí.*50,00/),
    ])
    expect(text(block)).toContain('Somando tudo R$ 150,00')
    fireEvent.click(within(block).getByRole('button', { name: /Copiar/ }))
    await settle()
    expect(writeText).toHaveBeenCalledWith('caio@example.test')
  })

  it('recolhe pra uma linha, lembra, e um mês novo abre de novo', async () => {
    fake.current!.tableResults.shares = [share('2026-08')]
    const first = open('/meses/2026-09')
    fireEvent.click(
      within(await owed()).getByRole('button', { name: /^Recolher/ }),
    )
    expect(within(await owed()).queryByText('Agosto')).toBeNull()
    expect(text(await owed())).toContain('R$ 50,00')
    first.unmount()

    const again = open('/meses/2026-09')
    expect(
      within(await owed()).getByRole('button', { name: /^Abrir/ }),
    ).toBeVisible()
    again.unmount()

    fake.current!.tableResults.shares = [share('2026-08', '2026-09')]
    open('/meses/2026-09')
    expect(
      within(await owed()).getByRole('button', { name: /^Recolher/ }),
    ).toBeVisible()
  })

  it('"Ver" abre o mês, com as compras', async () => {
    fake.current!.tableResults.shares = [share('2026-08', '2026-09')]
    open('/meses/2026-09')
    fireEvent.click(
      within(await owed()).getByRole('link', { name: /^Ver agosto/ }),
    )
    expect(await screen.findByText('Mercado 2026-08')).toBeVisible()
    expect(screen.queryByText('Mercado 2026-09')).toBeNull()
  })

  it('ninguém compartilha: nada na home', async () => {
    open('/meses/2026-09')
    await settle()
    expect(screen.queryByRole('region', { name: /^Você deve/ })).toBeNull()
  })
})

describe('a chave Pix do dono, uma pra todo mundo', () => {
  const row = (viewer: string, person: string | null, key: string | null) => ({
    viewer_id: viewer,
    person_id: person,
    viewer_email: `${viewer}@example.test`,
    owner_name: 'Caio',
    pix_key: key,
    pix_bank: key && 'nubank',
    data: {},
  })
  const pixWrites = () =>
    fake.current!.calls.filter(
      (call) =>
        call.table === 'shares' && 'pix_key' in (call.payload as object),
    )
  const pixRow = () => screen.findByRole('button', { name: /^Sua chave Pix/ })

  it('trocar grava em todas as linhas do dono, e dá pra apagar', async () => {
    fake.current!.tableResults.shares = [
      row('pai', null, 'velha@example.test'),
      row('vini', 'p1', 'velha@example.test'),
    ]
    open('/pessoas', sharedFixture())
    expect(await pixRow()).toHaveTextContent('velha@example.test')
    fireEvent.click(await pixRow())
    const dialog = screen.getByRole('dialog', { name: 'Sua chave Pix' })
    const key = within(dialog).getByLabelText('Chave')
    const save = within(dialog).getByRole('button', { name: 'Salvar' })
    fireEvent.change(key, { target: { value: ' ' } })
    fireEvent.click(save)
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Escreve')
    fireEvent.change(key, { target: { value: 'nova@example.test' } })
    fireEvent.click(save)
    await waitFor(() =>
      expect(pixWrites()).toEqual([
        expect.objectContaining({
          op: 'update',
          payload: { pix_key: 'nova@example.test', pix_bank: 'nubank' },
          filters: [['owner_id', 'u1']],
        }),
      ]),
    )
    expect(await screen.findByText('Chave Pix salva')).toBeVisible()
    expect(await pixRow()).toHaveTextContent('nova@example.test')
  })

  it('quem aceitou depois recebe a chave sozinho', async () => {
    fake.current!.tableResults.shares = [
      row('pai', null, 'caio@example.test'),
      row('vini', 'p1', null),
    ]
    open('/meses/2026-09', sharedFixture())
    await waitFor(() =>
      expect(pixWrites()).toEqual([
        expect.objectContaining({
          payload: { pix_key: 'caio@example.test', pix_bank: 'nubank' },
        }),
      ]),
    )
  })

  it('todos com a mesma chave: não grava nada', async () => {
    fake.current!.tableResults.shares = [
      row('pai', null, 'caio@example.test'),
      row('vini', 'p1', 'caio@example.test'),
    ]
    open('/pessoas', sharedFixture())
    await pixRow()
    await settle()
    expect(pixWrites()).toEqual([])
  })

  it('sem compartilhar com ninguém, a linha não aparece', async () => {
    open('/pessoas', sharedFixture())
    await settle()
    expect(screen.queryByText('Sua chave Pix')).toBeNull()
  })
})

describe('Resto das faturas', () => {
  it('troca o nome num diálogo', async () => {
    open('/pessoas', sharedFixture())
    fireEvent.click(screen.getByRole('button', { name: /^Nome/ }))
    const dialog = screen.getByRole('dialog', { name: 'Quem fica com o resto' })
    fireEvent.change(within(dialog).getByLabelText('Nome'), {
      target: { value: 'Painho' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /^Nome/ })).toHaveTextContent(
        'Painho',
      ),
    )
    expect(
      fake.current!.calls.some((call) => call.table === 'user_settings'),
    ).toBe(true)
  })
})
