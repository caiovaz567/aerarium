import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saveLook } from '../../app/look'
import { financeKey, type Finance } from '../../data/finance'
import { loadSharedWithMe } from '../../data/shared'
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
    expect(text(within(block).getByRole('heading'))).toContain('Setembro')
    expect(text(block.querySelector('.big-money')!)).toContain('R$ 50,00')
    const rows = within(block).getAllByRole('listitem').map(text)
    expect(rows).toEqual([
      expect.stringMatching(/^Nubank.*50,00/),
      expect.stringContaining('caio@example.test'),
      // Left behind: with its cards, one by one.
      expect.stringMatching(/^Agosto.*ficou aberto.*50,00.*VerNubank/),
      expect.stringMatching(/^Nubank.*50,00/),
      expect.stringMatching(/^Outubro.*vem aí.*50,00/),
    ])
    expect(text(block)).toContain('Somando tudo R$ 150,00')
    fireEvent.click(within(block).getByRole('button', { name: /Copiar/ }))
    await settle()
    expect(writeText).toHaveBeenCalledWith('caio@example.test')
  })

  it('lista cada cartão que falta pagar, e dentro quando fecha e vence', async () => {
    const one = share('2026-09')
    const card = one.data.cards[0]!
    const row = {
      ...one,
      data: {
        ...one.data,
        dueNextMonth: false,
        cards: [
          { ...card, closingDay: 10, dueDay: 17 },
          { ...card, id: 'c2', name: 'Inter', closingDay: 20, dueDay: 27 },
        ],
        expenses: [
          one.data.expenses[0]!,
          { ...one.data.expenses[0]!, id: 'x', cardId: 'c2' },
        ],
      },
    }
    fake.current!.tableResults.shares = [row]
    open('/meses/2026-09')
    const list = within(await owed()).getByRole('list', {
      name: 'Falta pagar de setembro',
    })
    expect(within(list).getAllByRole('listitem').map(text)).toEqual([
      'Nubankvence em 2 diasR$ 50,0017 de setembro',
      'Intervence em 12 diasR$ 50,0027 de setembro',
    ])
    fireEvent.click(screen.getByRole('link', { name: /^Ver as compras/ }))
    const nubank = await screen.findByRole('region', {
      name: 'Suas compras no Nubank',
    })
    expect(text(nubank)).toContain(
      'Fechou há 5 dias 10 de setembro Vence em 2 dias 17 de setembro',
    )
    expect(
      text(screen.getByRole('region', { name: 'Suas compras no Inter' })),
    ).toContain(
      'Fecha em 5 dias 20 de setembro Vence em 12 dias 27 de setembro',
    )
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

  it('o que o dono marcou aparece como pago, sem nada pra tocar', async () => {
    const base = share('2026-09')
    const other = { ...base.data.cards[0]!, id: 'c2', name: 'Inter' }
    const pix = {
      month: '2026-09',
      amount: '30.00',
      occurredAt: null,
      categoryId: null,
    }
    fake.current!.tableResults.shares = [
      {
        ...base,
        data: {
          cards: [...base.data.cards, other],
          expenses: [
            ...base.data.expenses,
            { ...base.data.expenses[0]!, id: 'x', cardId: 'c2' },
          ],
          lent: [
            { ...pix, id: 'l1', description: 'Gás', paidBackOn: '2026-09-12' },
            { ...pix, id: 'l2', description: 'Farmácia', paidBackOn: null },
          ],
          paidBack: [{ month: '2026-09', amount: '50.00', cardId: 'c1' }],
        },
      },
    ]
    open('/meses/2026-09')
    fireEvent.click(within(await owed()).getByRole('link', { name: /^Ver / }))
    await screen.findByRole('region', { name: 'Suas compras no Nubank' })
    const card = (name: string) =>
      text(screen.getByRole('region', { name }).firstElementChild!)
    expect(card('Suas compras no Nubank')).toContain('Pago')
    expect(card('Suas compras no Inter')).not.toContain('Pago')
    // One of the two Pix is still open: the block is not paid, the line is.
    expect(card('Por Pix ou dinheiro')).not.toContain('Pago')
    const line = (name: string) => text(screen.getByText(name).closest('li')!)
    expect(line('Gás')).toContain('Pago')
    expect(line('Farmácia')).not.toContain('Pago')
    expect(
      screen.queryByRole('button', { name: /^(Pago|Marcar como pago)/ }),
    ).toBeNull()
  })

  it('o dono marca com a tela aberta: aparece na hora, sem recarregar', async () => {
    const saved = (at: string, paidBack: unknown[]) => {
      const base = share('2026-09')
      return [{ ...base, updated_at: at, data: { ...base.data, paidBack } }]
    }
    fake.current!.tableResults.shares = saved('10:00', [])
    open('/meses/2026-09')
    const pane = await owed()
    expect(text(pane)).toContain('R$ 50,00')
    await waitFor(() => expect(fake.current!.lines.size).toBe(1))
    fake.current!.tableResults.shares = saved('10:01', [
      { month: '2026-09', amount: '20.00', cardId: 'c1' },
    ])
    act(() => fake.current!.tell())
    await waitFor(() => expect(text(pane)).toContain('R$ 30,00'))
  })

  it('quem não acompanha ninguém não fica escutando', async () => {
    fake.current!.tableResults.shares = []
    open('/meses/2026-09')
    await settle()
    expect(fake.current!.lines.size).toBe(0)
  })

  it('pergunta só se mudou, e traz tudo quando mudou', async () => {
    const saved = (at: string, month: string) => [
      { ...share(month), viewer_id: 'u1', updated_at: at },
    ]
    fake.current!.tableResults.shares = saved('10:00', '2026-08')
    const first = await loadSharedWithMe('u1')
    // Same time: what is known stays, whatever else came.
    fake.current!.tableResults.shares = saved('10:00', '2026-09')
    expect(await loadSharedWithMe('u1', first)).toBe(first)
    fake.current!.tableResults.shares = saved('10:01', '2026-09')
    const next = await loadSharedWithMe('u1', first)
    expect(next[0]!.expenses[0]!.month).toBe('2026-09')
    // No longer shared: nothing is left on the screen.
    fake.current!.tableResults.shares = []
    expect(await loadSharedWithMe('u1', next)).toEqual([])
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
