import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { financeKey } from '../../data/finance'
import { parseShared } from '../../data/shared'
import { fakeSupabase } from '../../test/fakeSupabase'
import { financeFixture } from '../../test/financeFixture'
import { renderApp as render } from '../../test/renderApp'
import { isoDate } from '../../domain/months'
import { cents } from '../../domain/money'
import {
  sharedDates,
  sharedFinance,
  sharedMonth,
  sharedOpen,
} from './sharedFinance'
import { canonical, shareData } from './snapshot'

// Sharing the cards with the other person's own account (read only).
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

// Fictitious: what "Caio" marked as the other person's.
const raw = {
  ownerName: 'Caio',
  pixKey: '12345678901',
  pixBank: 'santander',
  cards: [
    {
      id: 'c1',
      name: 'Santander Unique',
      color: null,
      bank: 'santander',
      sortOrder: 0,
    },
  ],
  expenses: [
    {
      id: 'e1',
      cardId: 'c1',
      month: '2026-09',
      description: 'Posto',
      note: null,
      amount: '50.00',
      spentOn: '2026-09-20',
      occurredAt: '2026-09-20T18:13:00.000Z',
      categoryId: null,
    },
  ],
  plans: [
    {
      id: 'p1',
      cardId: 'c1',
      description: 'Connexion',
      installmentAmount: '89.95',
      finalAdjustment: '0.00',
      totalInstallments: 2,
      firstMonth: '2026-09',
      categoryId: null,
    },
  ],
  rests: [{ cardId: 'c1', month: '2026-09', amount: '10.00' }],
  categories: [],
  paidBack: [{ month: '2026-09', amount: '20.00' }],
}

beforeEach(() => {
  fake.current = fakeSupabase()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-09-15T12:00:00-03:00'))
})
afterEach(() => {
  vi.useRealTimers()
  localStorage.removeItem('aerarium.perfil')
})

function renderApp(...args: Parameters<typeof render>) {
  const result = render(...args)
  fake.latest = () => result.client.getQueryData(financeKey('u1'))
  return result
}
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))
const text = (value: string | null | undefined) =>
  value?.replace(/\s/g, ' ') ?? ''

describe('o que o dono mostra, do lado de quem usa os cartões', () => {
  it('compras, parcelas e o resto do banco, menos o que já pagou', () => {
    const view = parseShared(raw)
    const finance = sharedFinance(view)
    expect(finance.months.map((item) => item.ref)).toEqual([
      '2026-09',
      '2026-10',
    ])
    expect(sharedMonth(view, finance, finance.months[0]!.ref)).toMatchObject({
      owed: 14995,
      paid: 2000,
      due: 12995,
      outside: 0,
    })
    expect(sharedMonth(view, finance, finance.months[1]!.ref).due).toBe(8995)
    // Nothing shared: no months, nothing to parse.
    expect(parseShared({ ownerName: 'X' })).toMatchObject({
      pixKey: null,
      cards: [],
      paidBack: [],
    })
  })
})

describe('o Pix que o dono fez pro pai', () => {
  it('vai na cópia, soma no que ele deve, e sai quando ele devolve', () => {
    const base = financeFixture()
    const september = base.months.find((item) => item.ref === '2026-09')!
    const copy = (paidBackOn: ReturnType<typeof isoDate> | null) =>
      shareData({
        ...base,
        otherPerson: 'Pai',
        bills: [
          ...base.bills,
          {
            id: 'pix',
            monthId: september.id,
            month: september.ref,
            description: 'Gás',
            amount: cents(11000),
            paid: true,
            paidOn: null,
            sortOrder: 9,
            forOther: true,
            paidBackOn,
          },
        ],
      })
    // Only the Pix goes: the owner's own bills stay home.
    expect(copy(null).lent).toEqual([
      expect.objectContaining({ description: 'Gás', amount: '110.00' }),
    ])
    const month = (paidBackOn: ReturnType<typeof isoDate> | null) => {
      const view = parseShared({
        ...raw,
        lent: copy(paidBackOn).lent,
      })
      return sharedMonth(view, sharedFinance(view), september.ref)
    }
    expect(month(null)).toMatchObject({ owed: 25995, paid: 2000, due: 23995 })
    expect(month(isoDate('2026-09-12'))).toMatchObject({
      owed: 25995,
      paid: 13000,
      due: 12995,
    })
  })
})

describe('a cópia que o dono grava', () => {
  it('só o que é do pai: nada do dono vai junto', () => {
    const finance = financeFixture()
    const data = shareData({
      ...finance,
      otherPerson: 'Pai',
      expenses: finance.expenses.map((item) =>
        item.description === 'Uber' ? { ...item, forOther: true } : item,
      ),
      incomes: [
        ...finance.incomes,
        {
          id: 'volta',
          monthId: finance.months[1]!.id,
          month: finance.months[1]!.ref,
          description: 'Pai pagou',
          amount: cents(1000),
          kind: 'from_other',
          sortOrder: 9,
        },
      ],
    })
    expect(data.expenses.map((item) => item.description)).toEqual(['Uber'])
    expect(data.plans).toEqual([])
    expect(data.rests).toEqual([])
    expect(data.cards.map((card) => card.name)).toEqual(['Nubank Teste'])
    expect(data.categories.map((item) => item.name)).toEqual(['Transporte'])
    expect(data.paidBack).toEqual([
      { month: '2026-09', amount: '10.00', cardId: null },
    ])
    // Keys in any order read the same.
    expect(canonical({ b: 1, a: [{ d: null, c: 'x' }] })).toBe(
      canonical({ a: [{ c: 'x', d: null }], b: 1 }),
    )
  })
})

describe('quando cada cartão fecha e vence, pra quem deve', () => {
  const finance = (closingDay: number | null, dueDay: number | null) => {
    const base = financeFixture()
    return {
      ...base,
      otherPerson: 'Pai',
      dueNextMonth: true,
      cards: base.cards.map((card) => ({ ...card, closingDay, dueDay })),
      expenses: base.expenses.map((item) => ({ ...item, forOther: true })),
    }
  }
  const september = isoDate('2026-09-01').slice(0, 7)
  const datesOf = (closingDay: number | null, dueDay: number | null) => {
    const view = parseShared(shareData(finance(closingDay, dueDay)))
    const seen = sharedFinance(view)
    const ref = seen.months.find((item) => item.ref === september)!.ref
    return sharedDates(view, seen, ref)
  }

  it('os dias vão na cópia, e mudar um muda a cópia', () => {
    expect(datesOf(25, 4)[0]).toMatchObject({
      closes: '2026-09-25',
      due: '2026-10-04',
      paid: false,
    })
    expect(datesOf(3, 10)[0]).toMatchObject({
      closes: '2026-10-03',
      due: '2026-10-10',
    })
    // A different copy is what makes the owner's app send it.
    expect(canonical(shareData(finance(25, 4)))).not.toBe(
      canonical(shareData(finance(25, 5))),
    )
  })

  it('uma cópia antiga, sem os dias, não mostra data nenhuma', () => {
    const view = parseShared(raw)
    expect(view.dueNextMonth).toBe(false)
    const seen = sharedFinance(view)
    const dates = sharedDates(view, seen, seen.months[0]!.ref)
    expect(dates[0]).toMatchObject({ closes: null, due: null })
    // Still listed, with how much.
    expect(sharedOpen(view, seen, seen.months[0]!.ref)).toMatchObject([
      { card: { id: 'c1' }, amount: 14995, due: null },
    ])
  })

  it('o que falta pagar, um por um, o que vence primeiro em cima', () => {
    const buy = (cardId: string, amount: string) => ({
      ...raw.expenses[0]!,
      id: cardId,
      cardId,
      amount,
    })
    const card = (id: string, dueDay: number) => ({
      ...raw.cards[0]!,
      id,
      name: id,
      closingDay: 25,
      dueDay,
    })
    const lent = (id: string, paidBackOn: string | null) => ({
      id,
      month: '2026-09',
      description: id,
      amount: '30.00',
      occurredAt: null,
      categoryId: null,
      paidBackOn,
    })
    const view = parseShared({
      ...raw,
      dueNextMonth: true,
      cards: [card('late', 9), card('soon', 4), card('paid', 1)],
      expenses: [
        buy('late', '10.00'),
        buy('soon', '20.00'),
        buy('paid', '5.00'),
      ],
      plans: [],
      rests: [],
      lent: [lent('gas', null), lent('farmacia', '2026-09-30')],
      paidBack: [{ month: '2026-09', amount: '5.00', cardId: 'paid' }],
    })
    const seen = sharedFinance(view)
    const ref = seen.months[0]!.ref
    const open = sharedOpen(view, seen, ref)
    expect(
      open.map((item) => [item.card?.id ?? null, item.amount, item.due]),
    ).toEqual([
      ['soon', 2000, '2026-10-04'],
      ['late', 1000, '2026-10-09'],
      [null, 3000, null],
    ])
    // What is listed is what is asked for.
    expect(sharedMonth(view, seen, ref).due).toBe(6000)
  })
})

describe('Cartões do Caio, na conta de quem usa', () => {
  it('Meses mostra a entrada; a tela tem o que falta pagar, o Pix e as compras', async () => {
    const { ownerName, pixKey, pixBank, ...data } = raw
    fake.current!.tableResults.shares = [
      { owner_name: ownerName, pix_key: pixKey, pix_bank: pixBank, data },
    ]
    const writeText = vi.fn(() => Promise.resolve())
    Object.assign(navigator, { clipboard: { writeText } })
    renderApp('/meses/2026-09')
    const entry = await screen.findByRole('link', { name: /Cartões do Caio/ })
    expect(text(entry.textContent)).toContain('Setembro: falta pagar R$ 129,95')
    fireEvent.click(entry)
    expect(
      await screen.findByRole('heading', { name: 'Cartões do Caio' }),
    ).toBeVisible()
    const hero = screen.getByRole('region', {
      name: 'O que você deve ao Caio',
    })
    expect(text(hero.textContent)).toContain(
      'Falta pagar ao Caio em SetembroR$ 129,95',
    )
    expect(text(hero.textContent)).toContain(
      'Nos cartões do Caio: R$ 149,95 · você já pagou R$ 20,00',
    )
    const pix = screen.getByRole('region', { name: 'Pagar por Pix' })
    expect(text(pix.textContent)).toContain(
      'Transfira R$ 129,95 pro Caio no Santander.CPF 123.456.789-01',
    )
    fireEvent.click(within(pix).getByRole('button', { name: 'Copiar chave' }))
    await settle()
    expect(writeText).toHaveBeenCalledWith('12345678901')
    expect(screen.getByText('Chave Pix copiada')).toBeVisible()
    const byType = screen.getByRole('group', { name: 'Por tipo' })
    fireEvent.click(within(byType).getByRole('button', { name: /^Santander/ }))
    expect(within(byType).getByText('Posto')).toBeVisible()
    expect(within(byType).getByText('Resto da fatura no banco')).toBeVisible()
    fireEvent.click(screen.getByRole('link', { name: 'Próximo mês' }))
    expect(
      text(
        screen.getByRole('region', { name: 'O que você deve ao Caio' })
          .textContent,
      ),
    ).toContain('R$ 89,95')
  })

  it('pagou tudo do mês: a tela diz que está pago', async () => {
    const { ownerName, pixKey, pixBank, ...data } = raw
    fake.current!.tableResults.shares = [
      {
        owner_name: ownerName,
        pix_key: pixKey,
        pix_bank: pixBank,
        data: { ...data, paidBack: [{ month: '2026-09', amount: '149.95' }] },
      },
    ]
    renderApp('/compartilhado')
    const hero = await screen.findByRole('region', {
      name: 'O que você deve ao Caio',
    })
    expect(text(hero.textContent)).toContain(
      'Você pagou tudo de setembro (R$ 149,95).',
    )
  })

  it('virou o mês: abre no que falta pagar; tudo pago, no mês novo', async () => {
    vi.setSystemTime(new Date('2026-11-02T12:00:00-03:00'))
    const { ownerName, pixKey, pixBank, ...data } = raw
    const share = (paidBack: { month: string; amount: string }[]) => [
      {
        owner_name: ownerName,
        pix_key: pixKey,
        pix_bank: pixBank,
        data: { ...data, paidBack },
      },
    ]
    // September still owes: it opens there.
    fake.current!.tableResults.shares = share([])
    const first = renderApp('/compartilhado')
    const hero = () =>
      screen.getByRole('region', { name: 'O que você deve ao Caio' })
    await screen.findByRole('region', { name: 'O que você deve ao Caio' })
    expect(text(hero().textContent)).toContain(
      'Falta pagar ao Caio em Setembro',
    )
    first.unmount()
    // All paid: November, the month today, even with nothing in it yet.
    fake.current!.tableResults.shares = share([
      { month: '2026-09', amount: '149.95' },
      { month: '2026-10', amount: '89.95' },
    ])
    renderApp('/compartilhado')
    await screen.findByRole('region', { name: 'O que você deve ao Caio' })
    expect(text(hero().textContent)).toContain('Novembro com Caio')
  })

  it('sem nada compartilhado: Meses de sempre, e a tela diz que não tem nada', async () => {
    renderApp('/meses/2026-09')
    await settle()
    expect(screen.queryByRole('link', { name: /Cartões do/ })).toBeNull()
    renderApp('/compartilhado')
    expect(await screen.findByText('Nada compartilhado com você')).toBeVisible()
  })
})

describe('do lado do dono', () => {
  const withDad = () => ({ ...financeFixture(), otherPerson: 'Pai' })

  it('compartilha com a conta do pai, com a chave Pix, e grava a cópia', async () => {
    fake.current!.functionResults.share = { found: true }
    localStorage.setItem('aerarium.perfil', 'other')
    renderApp('/meses/2026-09', undefined, withDad())
    fireEvent.click(screen.getByRole('button', { name: 'Compartilhar' }))
    const dialog = screen.getByRole('dialog', {
      name: 'Compartilhar com o Pai',
    })
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Compartilhar' }),
    )
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'Coloca o e-mail da conta do Pai no Aerarium.',
    )
    const type = (label: string, value: string) =>
      fireEvent.change(within(dialog).getByLabelText(label), {
        target: { value },
      })
    type('E-mail da conta do Pai', 'pai@example.test')
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Compartilhar' }),
    )
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'Coloca o seu nome',
    )
    type('Seu nome, como ele vai ver', 'Caio')
    type('Banco da sua chave Pix', 'santander')
    type('Sua chave Pix (opcional)', '123.456.789-01')
    // What the database has once the share exists (the copy still empty).
    fake.current!.tableResults.shares = [
      {
        viewer_email: 'pai@example.test',
        owner_name: 'Caio',
        pix_key: '123.456.789-01',
        pix_bank: 'santander',
        data: {},
      },
    ]
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Compartilhar' }),
    )
    await waitFor(() =>
      expect(fake.current!.functionCalls).toContainEqual({
        name: 'share',
        body: {
          email: 'pai@example.test',
          ownerName: 'Caio',
          pixKey: '123.456.789-01',
          pixBank: 'santander',
        },
      }),
    )
    expect(await screen.findByText('Compartilhado com o Pai')).toBeVisible()
    // The owner's app writes the copy the other person reads.
    await waitFor(
      () =>
        expect(fake.current!.calls).toContainEqual(
          expect.objectContaining({
            table: 'shares',
            op: 'update',
            payload: expect.objectContaining({
              data: expect.objectContaining({ expenses: [] }),
            }),
          }),
        ),
      { timeout: 3000 },
    )
    expect(await screen.findByText(/Ele já vê, na conta dele/)).toBeVisible()
  })

  it('e-mail sem conta no Aerarium: avisa pra ele criar primeiro', async () => {
    fake.current!.functionResults.share = { found: false }
    localStorage.setItem('aerarium.perfil', 'other')
    renderApp('/meses/2026-09', undefined, withDad())
    fireEvent.click(screen.getByRole('button', { name: 'Compartilhar' }))
    const dialog = screen.getByRole('dialog', {
      name: 'Compartilhar com o Pai',
    })
    fireEvent.change(within(dialog).getByLabelText('E-mail da conta do Pai'), {
      target: { value: 'ninguem@example.test' },
    })
    fireEvent.change(
      within(dialog).getByLabelText('Seu nome, como ele vai ver'),
      { target: { value: 'Caio' } },
    )
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Compartilhar' }),
    )
    expect(
      await within(dialog).findByText(/O Pai precisa criar a conta primeiro/),
    ).toBeVisible()
  })

  it('usuário normal não vê nada disso', () => {
    renderApp('/config')
    expect(screen.queryByText(/Conta do .* no Aerarium/)).toBeNull()
  })
})
