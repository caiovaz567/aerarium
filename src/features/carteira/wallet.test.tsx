import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saveLook } from '../../app/look'
import { financeKey } from '../../data/finance'
import { cents } from '../../domain/money'
import { isoDate, month } from '../../domain/months'
import { fakeSupabase } from '../../test/fakeSupabase'
import { renderApp as render, signedIn } from '../../test/renderApp'
import { sharedFixture } from '../../test/sharedFixture'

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

beforeEach(() => {
  fake.current = fakeSupabase()
  saveLook('paisagem')
})

function open(path = '/meses/2026-09', finance = sharedFixture()) {
  const result = render(path, signedIn, finance)
  fake.latest = () => result.client.getQueryData(financeKey('u1'))
  return result
}
const text = (node: Element | null) => node?.textContent?.replace(/\s/g, ' ')
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))
const writes = () => fake.current!.calls.filter((call) => call.op !== 'select')
const press = (name: string | RegExp, scope?: HTMLElement) =>
  fireEvent.click(
    (scope ? within(scope) : screen).getByRole('button', { name }),
  )
// The one on top: a dialog can open over another.
const dialog = () => screen.getAllByRole('dialog').at(-1)!
const type = (value: string) =>
  fireEvent.change(screen.getByLabelText('Quanto foi?'), { target: { value } })
const pick = (name: string, value: string) =>
  fireEvent.change(within(dialog()).getByRole('combobox', { name }), {
    target: { value },
  })

describe('Carteira', () => {
  it('mostra os mesmos números de Meses', () => {
    open()
    const summary = screen.getByRole('region', { name: 'Resumo do mês' })
    // Whoever else uses the cards never changes the owner's balance.
    expect(text(summary)).toContain('R$ 4.226,83')
    expect(text(summary)).toContain('Falta pagar R$ 773,27')
    expect(text(screen.getByRole('region', { name: /Te devem/ }))).toContain(
      'R$ 160,00',
    )
    expect(
      text(screen.getByRole('button', { name: /^Nubank Teste/ })),
    ).toContain('R$ 442,92')
  })

  it('cartões da maior fatura pra menor, também depois de paga', () => {
    const finance = sharedFixture()
    const order = () =>
      screen
        .getAllByRole('button', { name: /^(Nubank Teste|Cartão com um nome)/ })
        .map((button) => button.textContent!.slice(0, 6))
    const first = open()
    expect(order()).toEqual(['Nubank', 'Cartão'])
    first.unmount()
    open('/meses/2026-09', {
      ...finance,
      invoices: finance.invoices.map((item) =>
        item.id === 'v9a'
          ? {
              ...item,
              paid: true,
              closedTotal: cents(50292),
              paidOn: isoDate('2026-09-10'),
            }
          : item,
      ),
    })
    expect(order()).toEqual(['Nubank', 'Cartão'])
  })

  describe('o mês virou com cartão sem pagar', () => {
    // September is today's month; August's invoice of the card is open again.
    const turned = (own = true) => {
      const base = sharedFixture()
      return {
        ...base,
        ...(own && { dueNextMonth: true }),
        cards: base.cards.map((card) => ({ ...card, dueDay: 18 })),
        invoices: base.invoices.map((item) =>
          item.month === '2026-08'
            ? { ...item, paid: false, paidOn: null, closedTotal: null }
            : item,
        ),
      }
    }
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-09-15T12:00:00-03:00'))
    })
    afterEach(() => void vi.useRealTimers())
    const left = () => screen.queryByRole('region', { name: 'Ficou de agosto' })
    const summary = () =>
      text(screen.getByRole('region', { name: 'Resumo do mês' }))

    it('ele vem junto, sem mexer no saldo, e some depois de pago', async () => {
      const first = open('/meses/2026-09')
      const before = summary()
      first.unmount()
      const { unmount } = open('/meses/2026-09', turned())
      expect(summary()).toBe(before)
      expect(text(left())).toContain('Falta pagar de agosto')
      expect(text(left())).toContain('vence em 3 dias')
      expect(text(left())).toContain('18 de setembro')
      press(/^Marcar como pago: fatura Nubank Teste de agosto/, left()!)
      await settle()
      expect(writes()[0]).toMatchObject({ table: 'invoices', op: 'update' })
      // It leaves, and being the last one takes the block along; the balance
      // did not move.
      expect(left()).toHaveAttribute('data-gone')
      expect(summary()).toBe(before)
      // "Desfazer" brings both back.
      press('Desfazer')
      await settle()
      expect(left()).not.toHaveAttribute('data-gone')
      press(/^Marcar como pago: fatura Nubank Teste de agosto/, left()!)
      await settle()
      expect(left()).toHaveAttribute('data-gone')
      unmount()
    })

    it('tocar nele abre a fatura do mês dele', () => {
      open('/meses/2026-09', turned())
      press(/^Nubank Teste/, left()!)
      expect(dialog()).toHaveAccessibleName('Fatura de agosto')
    })

    it('só no mês de hoje, e só pra quem conta a fatura assim', () => {
      const ahead = open('/meses/2026-10', turned())
      expect(left()).toBeNull()
      ahead.unmount()
      const other = open('/meses/2026-09', turned(false))
      expect(left()).toBeNull()
      other.unmount()
      // All paid, and one with nothing in it: nothing to bring along.
      open('/meses/2026-09', { ...sharedFixture(), dueNextMonth: true })
      expect(left()).toHaveAttribute('data-gone')
      expect(left()!.querySelector('.bank-card')).toBeNull()
    })
  })

  it('sem outras pessoas, não fala em dívida', () => {
    const finance = sharedFixture()
    open('/meses/2026-09', {
      ...finance,
      otherPerson: null,
      people: [],
      expenses: finance.expenses.filter(
        (item) => !item.forOther && !item.personId,
      ),
    })
    expect(screen.queryByText(/te deve/)).not.toBeInTheDocument()
  })

  it('abre as contas num modal e marca uma como paga', async () => {
    open()
    press(/^Contas/)
    expect(
      within(dialog()).getByRole('heading', { name: 'Falta pagar em contas' }),
    ).toBeInTheDocument()
    press('Marcar como pago: Conta de luz', dialog())
    await settle()
    await waitFor(() =>
      expect(writes()).toEqual([
        expect.objectContaining({
          table: 'bills',
          op: 'update',
          payload: expect.objectContaining({ paid: true }),
        }),
      ]),
    )
    // Esc closes it and the wallet is still there.
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Contas/ })).toBeVisible()
  })

  it('pessoa com compras em dois cartões: um grupo por cartão', async () => {
    open()
    press('Ver Pai')
    const nubank = within(dialog()).getByRole('region', {
      name: 'Pai no Nubank Teste',
    })
    const outro = within(dialog()).getByRole('region', {
      name: /Pai no Cartão com um nome/,
    })
    expect(text(nubank)).toContain('R$ 60,00')
    expect(within(nubank).getAllByRole('listitem')).toHaveLength(2)
    expect(text(outro)).toContain('R$ 70,00')
    // Paying back one card leaves the other due.
    press('Marcar como pago: parte de Pai no Nubank Teste', dialog())
    await settle()
    expect(text(dialog())).toContain('Já devolveu R$ 60,00 de R$ 130,00')
    await waitFor(() =>
      expect(writes()).toEqual([
        expect.objectContaining({
          table: 'incomes',
          op: 'insert',
          payload: expect.objectContaining({
            amount: '60.00',
            kind: 'from_other',
            invoice_id: 'v9a',
          }),
        }),
      ]),
    )
    press('Fechar', dialog())
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('no Te deve, os cartões abrem e fecham, e o mês troca ali mesmo', async () => {
    const finance = sharedFixture()
    const base = finance.plans[0]!
    open('/meses/2026-09', {
      ...finance,
      plans: [
        ...finance.plans,
        {
          ...base,
          id: 'novo',
          cardId: 'c1',
          description: 'Superlar',
          installmentAmount: cents(7499),
          finalAdjustment: cents(0),
          totalInstallments: 2,
          firstMonth: month('2026-10'),
          occurredAt: '2026-09-15T16:45:00Z',
          forOther: true,
          personId: null,
        },
      ],
    })
    press('Ver Pai')
    const card = () =>
      within(dialog()).getByRole('button', { name: /^Nubank Teste/ })
    expect(card()).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(card())
    expect(card()).toHaveAttribute('aria-expanded', 'true')
    // October was not even created: it is seen from here, with nothing saved.
    const months = within(dialog()).getByRole('group', { name: 'Ver o mês' })
    fireEvent.click(within(months).getByRole('button', { name: /^Outubro/ }))
    expect(within(dialog()).getByText('Superlar')).toBeInTheDocument()
    expect(text(dialog())).toContain('15 set, 13:45')
    expect(
      within(dialog()).queryByRole('button', { name: /pagou/ }),
    ).not.toBeInTheDocument()
    await settle()
    expect(writes()).toEqual([])
  })

  it('Pix pro Pai: sai do saldo, fica no Te deve, e volta quando ele devolve', async () => {
    open()
    press('Lançar gasto ou entrada')
    type('10000')
    pick('Onde', 'none')
    pick('De quem', 'other')
    // It is already gone: nothing to ask about having paid it.
    expect(
      within(dialog()).queryByRole('checkbox', { name: /paguei/i }),
    ).not.toBeInTheDocument()
    expect(text(dialog())).toContain('Pai fica te devendo mais R$ 100,00')
    expect(text(dialog())).toContain('setembro fica com R$ 4.126,83 até voltar')
    press('Lançar', dialog())
    await settle()
    const month = () => screen.getByRole('region', { name: 'Resumo do mês' })
    await waitFor(() => expect(text(month())).toContain('R$ 4.126,83'))
    expect(writes().at(-1)).toMatchObject({
      table: 'bills',
      op: 'insert',
      payload: { for_other: true, person_id: null, paid: true },
    })
    press('Ver Pai')
    fireEvent.click(
      within(dialog()).getByRole('button', { name: /^Pix e dinheiro/ }),
    )
    press(/^Marcar como pago: Gasto/, dialog())
    await settle()
    expect(writes().at(-1)).toMatchObject({
      table: 'bills',
      op: 'update',
      payload: { paid_back_on: expect.stringMatching(/^\d{4}-/) },
    })
    press('Fechar', dialog())
    await waitFor(() => expect(text(month())).toContain('R$ 4.226,83'))
  })

  it('"Pai pagou tudo" acerta os cartões e o Pix, e desfaz os dois', async () => {
    const finance = sharedFixture()
    const september = finance.months.find((item) => item.ref === '2026-09')!
    open('/meses/2026-09', {
      ...finance,
      bills: [
        ...finance.bills,
        {
          id: 'pix',
          monthId: september.id,
          month: september.ref,
          description: 'Gás',
          amount: cents(10000),
          paid: true,
          paidOn: null,
          sortOrder: 9,
          forOther: true,
        },
      ],
    })
    press('Ver Pai')
    expect(text(dialog())).toContain('R$ 230,00')
    press('Pai pagou tudo', dialog())
    await settle()
    const saved = () =>
      writes().map((call) => [call.table, call.op, call.payload])
    // R$ 130,00 for the cards, and the Pix marked by itself.
    expect(saved()).toEqual([
      ['incomes', 'insert', expect.objectContaining({ amount: '130.00' })],
      ['bills', 'update', { paid_back_on: expect.any(String) }],
    ])
    press('Desfazer o pagamento', dialog())
    await settle()
    expect(saved().slice(2)).toEqual([
      ['incomes', 'delete', undefined],
      ['bills', 'update', { paid_back_on: null }],
    ])
  })

  it('na fatura, escolhe de quem e o que ver', () => {
    open()
    press(/^Nubank Teste/)
    const who = () =>
      within(dialog()).getByRole('group', { name: 'Ver a parte de' })
    expect(
      within(who()).getByRole('button', { name: /^Você/ }),
    ).toHaveAttribute('aria-pressed', 'true')
    // The owner's installments, away from the purchases.
    // Everything is there without choosing anything.
    expect(within(dialog()).getByText('Notebook')).toBeInTheDocument()
    expect(within(dialog()).getByText('Uber')).toBeInTheDocument()
    // Picking a total leaves only that kind; again, everything is back.
    press(/^Parcelas/, dialog())
    expect(within(dialog()).queryByText('Uber')).not.toBeInTheDocument()
    press(/^Parcelas/, dialog())
    expect(within(dialog()).getByText('Uber')).toBeInTheDocument()
    expect(within(dialog()).getByText('parcela 2 de 10')).toBeInTheDocument()
    // Someone else's part, in the same place.
    press(/^Pai/, who())
    expect(within(dialog()).queryByText('Notebook')).not.toBeInTheDocument()
    press('Ver Pai em todos os cartões', dialog())
    expect(
      within(dialog()).getByRole('region', { name: 'Pai no Nubank Teste' }),
    ).toBeInTheDocument()
  })

  it('a engrenagem abre Ajustes direto, e o resto está na Carteira', () => {
    open()
    for (const name of [/^Contas/, /^Entradas/, /^Parcelas/, /^Assinaturas/])
      expect(screen.getByRole('button', { name })).toBeInTheDocument()
    press('Ajustes')
    expect(
      within(dialog()).getByRole('heading', { name: 'Ajustes' }),
    ).toBeInTheDocument()
    expect(
      within(dialog()).getByRole('button', { name: /^Paisagem/ }),
    ).toBeInTheDocument()
  })

  it('Pessoas abre por cima de Ajustes, e o X volta pra ele', () => {
    open()
    press('Ajustes')
    fireEvent.click(within(dialog()).getByRole('link', { name: /^Pessoas/ }))
    expect(dialog()).toHaveAccessibleName('Pessoas')
    expect(screen.getAllByRole('dialog')).toHaveLength(2)
    press('Fechar', dialog())
    expect(
      within(dialog()).getByRole('heading', { name: 'Ajustes' }),
    ).toBeInTheDocument()
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
  })

  it('a privacidade abre por cima de Ajustes', () => {
    open('/config')
    press('Política de privacidade', dialog())
    const text = screen.getByRole('dialog', { name: 'Privacidade' })
    expect(text).toHaveTextContent('O que o app não guarda')
    expect(screen.getAllByRole('dialog')).toHaveLength(2)
  })

  it('lança um gasto digitando só o valor', async () => {
    open()
    press('Lançar gasto ou entrada')
    type('4590')
    expect(within(dialog()).getByLabelText('Quanto foi?')).toHaveValue('45,90')
    expect(text(dialog())).toContain('Setembro fica com R$ 4.180,93')
    press('Lançar', dialog())
    await waitFor(() =>
      expect(writes()).toEqual([
        expect.objectContaining({
          table: 'invoice_expenses',
          op: 'insert',
          payload: expect.objectContaining({ amount: '45.90' }),
        }),
      ]),
    )
  })

  it('parcelado: escolhe as vezes e vê o valor e até quando vai', async () => {
    open()
    press('Lançar gasto ou entrada')
    type('120000')
    press('Parcelado', dialog())
    expect(screen.getByLabelText('Valor total da compra')).toBeInTheDocument()
    pick('Vezes', '10')
    expect(text(dialog())).toContain('10 de R$ 120,00')
    expect(text(dialog())).toContain('Setembro fica com R$ 4.106,83')
    press('Lançar', dialog())
    await waitFor(() =>
      expect(writes()).toEqual([
        expect.objectContaining({
          table: 'installment_plans',
          op: 'insert',
          payload: expect.objectContaining({
            installment_amount: '120.00',
            total_installments: 10,
            // The day and time it was bought, like any purchase.
            occurred_at: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
          }),
        }),
      ]),
    )
  })

  it('parcelado escolhido antes do valor: digitar não derruba o app', () => {
    open()
    press('Lançar gasto ou entrada')
    press('Parcelado', dialog())
    // Typed one digit at a time: R$ 0,01 cannot be split in two.
    for (const value of ['1', '12', '120', '12000']) {
      fireEvent.change(screen.getByLabelText('Valor total da compra'), {
        target: { value },
      })
      expect(dialog()).toBeInTheDocument()
    }
    expect(text(dialog())).toContain('2 de R$ 60,00')
  })

  it('conta no Pix que ainda vai pagar entra em aberto', async () => {
    open()
    press('Lançar gasto ou entrada')
    type('500')
    pick('Onde', 'none')
    fireEvent.click(within(dialog()).getByRole('checkbox', { name: /paguei/i }))
    press('Lançar', dialog())
    await waitFor(() =>
      expect(writes()).toEqual([
        expect.objectContaining({
          table: 'bills',
          op: 'insert',
          payload: expect.objectContaining({ paid: false }),
        }),
      ]),
    )
  })
})

describe('a dica do visual novo', () => {
  const tip = () => screen.queryByRole('region', { name: 'Dica' })
  beforeEach(() => localStorage.setItem('aerarium.visual.dica', '1'))

  it('"Entendi" some com ela, e ela não volta', () => {
    const first = open()
    expect(tip()).toHaveTextContent('e o antigo também')
    press('Entendi')
    expect(tip()).toBeNull()
    first.unmount()
    open()
    expect(tip()).toBeNull()
  })

  it('"Ver visuais" abre Ajustes, com o antigo na lista', () => {
    open()
    press('Ver visuais')
    expect(
      within(dialog()).getByRole('button', { name: /^Antigo/ }),
    ).toBeInTheDocument()
  })

  it('quem nunca teve a dica não vê nada', () => {
    localStorage.removeItem('aerarium.visual.dica')
    open()
    expect(tip()).toBeNull()
  })
})

describe('as outras telas na Carteira', () => {
  it('Ajustes abre por cima da carteira e fechar volta pro mês', () => {
    open('/config')
    expect(
      within(dialog()).getByRole('heading', { name: 'Ajustes', level: 2 }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('region', { name: 'Resumo do mês', hidden: true }),
    ).toBeInTheDocument()
    press('Fechar', dialog())
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Resumo do mês' })).toBeVisible()
  })

  it('escolher o visual em Ajustes troca o app na hora, e dá pra voltar', () => {
    saveLook('atual')
    open('/config')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(document.documentElement.dataset.look).toBeUndefined()
    press(/^Cidade/)
    expect(document.documentElement.dataset.look).toBe('cidade')
    expect(dialog()).toBeInTheDocument()
    press(/^Antigo/, dialog())
    expect(document.documentElement.dataset.look).toBeUndefined()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  describe('no computador', () => {
    beforeEach(() => {
      const real = window.matchMedia
      const spy = vi.spyOn(window, 'matchMedia').mockImplementation((query) =>
        query.includes('1100px')
          ? ({
              matches: true,
              addEventListener: () => {},
              removeEventListener: () => {},
            } as unknown as MediaQueryList)
          : real(query),
      )
      return () => spy.mockRestore()
    })
    const pane = (name: string) => screen.getByRole('region', { name })

    it('mostra o mês inteiro, com todas as opções à vista', () => {
      open()
      expect(text(pane('Resumo do mês'))).toContain('R$ 4.226,83')
      // Each card says what the others have in it.
      expect(text(pane('Cartões'))).toContain('Pai R$')
      for (const name of [
        'Marcar como pago: fatura Nubank Teste',
        'Novo cartão',
        'Pai pagou',
        'Lançar gasto ou entrada',
        /Excel/,
      ])
        expect(screen.getByRole('button', { name })).toBeInTheDocument()
      const nav = screen.getByRole('navigation', { name: 'Seções' })
      expect(
        within(nav)
          .getAllByRole('link')
          .map((link) => link.textContent),
      ).toEqual(['Mês', 'Pessoas', 'Ajustes'])
    })

    it('marca uma fatura como paga no próprio cartão', async () => {
      open()
      press('Marcar como pago: fatura Nubank Teste')
      await settle()
      await waitFor(() =>
        expect(
          screen.getByRole('button', { name: 'Pago: fatura Nubank Teste' }),
        ).toBeInTheDocument(),
      )
      expect(writes().some((call) => call.table === 'invoices')).toBe(true)
    })

    it('exclui uma conta na linha, com desfazer', async () => {
      open()
      const trash = within(pane('Contas')).getAllByRole('button', {
        name: /^Excluir/,
      })[0]!
      const name = trash.getAttribute('aria-label')!.replace('Excluir ', '')
      fireEvent.click(trash)
      await settle()
      expect(within(pane('Contas')).queryByText(name)).not.toBeInTheDocument()
      press('Desfazer')
      await settle()
      expect(within(pane('Contas')).getByText(name)).toBeInTheDocument()
    })

    it('uma pessoa abre por cima, com os cartões que usou', () => {
      open()
      fireEvent.click(
        within(pane('Te devem')).getAllByRole('button', { name: /^Pai/ })[0]!,
      )
      expect(dialog()).toHaveTextContent('Pai te deve')
      expect(
        within(dialog()).getByRole('button', { name: 'Onde' }),
      ).toBeInTheDocument()
    })

    it('Ajustes é uma página, não um modal', () => {
      open()
      const nav = screen.getByRole('navigation', { name: 'Seções' })
      fireEvent.click(within(nav).getByRole('link', { name: 'Ajustes' }))
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(
        screen.getByRole('button', { name: /^Paisagem/ }),
      ).toBeInTheDocument()
    })
  })
})
