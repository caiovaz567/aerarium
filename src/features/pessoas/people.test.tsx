import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeSupabase } from '../../test/fakeSupabase'
import { financeFixture } from '../../test/financeFixture'
import { renderApp } from '../../test/renderApp'
import { canonical, shareData } from '../compartilhado/snapshot'

const fake = vi.hoisted(() => ({
  current: null as ReturnType<
    typeof import('../../test/fakeSupabase').fakeSupabase
  > | null,
}))
vi.mock('../../data/supabase', () => ({ supabase: () => fake.current!.client }))

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))
const open = async (path = '/pessoas', other: string | null = null) => {
  renderApp(path, undefined, { ...financeFixture(), otherPerson: other })
  await settle()
}
const dialog = (name: string) => screen.getByRole('dialog', { name })
const addForm = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Adicionar pessoa' }))
  return dialog('Adicionar pessoa')
}
const noAccount = (form: HTMLElement) =>
  fireEvent.click(within(form).getByRole('button', { name: 'Não tem' }))
const type = (
  form: HTMLElement,
  value: string,
  label = 'Usuário da pessoa',
) => {
  fireEvent.change(within(form).getByLabelText(label), {
    target: { value },
  })
  fireEvent.click(within(form).getByRole('button', { name: 'Adicionar' }))
}
// What the function "people" answers, by action.
let answers: Record<string, unknown>
const asked = (action: string) =>
  fake.current!.functionCalls.find(
    (item) => (item.body as { action: string }).action === action,
  )?.body

beforeEach(() => {
  fake.current = fakeSupabase()
  answers = { list: { people: [] }, invitations: { invitations: [] } }
  fake.current.functionResults.people = (body: { action: string }) =>
    answers[body.action]
})

describe('seu usuário', () => {
  it('escolhe, aceita ponto e limpa o que foi digitado', async () => {
    await open()
    expect(screen.getByText('Nenhum ainda')).toBeVisible()
    // The button waits for the username to load.
    const choose = screen.getByRole('button', { name: 'Escolher' })
    await waitFor(() => expect(choose).toBeEnabled())
    fireEvent.click(choose)
    const form = dialog('Seu usuário')
    const field = within(form).getByLabelText('Usuário')
    fireEvent.change(field, { target: { value: 'jo' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar' }))
    await waitFor(() =>
      expect(within(form).getByRole('alert')).toHaveTextContent(/3 a 20/),
    )
    expect(fake.current!.calls).toEqual([])
    fireEvent.change(field, { target: { value: ' @Caio.Vaz ' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar' }))
    await waitFor(() =>
      expect(fake.current!.calls[0]).toMatchObject({
        table: 'usernames',
        op: 'upsert',
        payload: { user_id: 'u1', username: 'caio.vaz' },
      }),
    )
    expect(await screen.findByText('Agora você é @caio.vaz')).toBeVisible()
  })

  it('mostra o que já tem', async () => {
    fake.current!.tableResults.usernames = [{ username: 'caio' }]
    await open()
    expect(await screen.findByText('@caio')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Trocar' })).toBeVisible()
  })

  it('copia pra passar pra quem quer te adicionar', async () => {
    fake.current!.tableResults.usernames = [{ username: 'caio' }]
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })
    await open()
    fireEvent.click(await screen.findByRole('button', { name: 'Copiar' }))
    expect(writeText).toHaveBeenCalledWith('@caio')
    expect(await screen.findByText('Usuário copiado')).toBeVisible()
  })

  it('sem como copiar, mostra o usuário', async () => {
    fake.current!.tableResults.usernames = [{ username: 'caio' }]
    Object.defineProperty(navigator, 'clipboard', {
      value: undefined,
      configurable: true,
    })
    await open()
    fireEvent.click(await screen.findByRole('button', { name: 'Copiar' }))
    expect(await screen.findByText('Seu usuário: @caio')).toBeVisible()
  })
})

describe('adicionar pessoa', () => {
  it('não tem Aerarium: só o nome, sem convite', async () => {
    await open()
    const form = addForm()
    noAccount(form)
    type(form, '   ', 'Nome')
    await waitFor(() =>
      expect(within(form).getByRole('alert')).toHaveTextContent(/Coloca/),
    )
    type(form, ' @Prima ', 'Nome')
    await waitFor(() =>
      expect(fake.current!.calls[0]).toMatchObject({
        table: 'people',
        op: 'insert',
        payload: { user_id: 'u1', name: 'Prima' },
      }),
    )
    expect(asked('add')).toBeUndefined()
    expect(await screen.findByText('Prima entrou na sua lista')).toBeVisible()
  })

  it('tem Aerarium: convida, com ou sem @', async () => {
    answers.add = { result: 'ok' }
    await open()
    type(addForm(), 'Joao.Silva')
    await waitFor(() =>
      expect(asked('add')).toEqual({ action: 'add', username: 'joao.silva' }),
    )
    expect(fake.current!.calls).toEqual([])
    expect(
      await screen.findByText('Convite enviado pra @joao.silva'),
    ).toBeVisible()
  })

  it('usuário que não existe: avisa na janela e não salva nada', async () => {
    answers.add = { result: 'not-found' }
    await open()
    const form = addForm()
    type(form, 'joao')
    await waitFor(() =>
      expect(within(form).getByRole('alert')).toHaveTextContent(/Não achei/),
    )
    expect(fake.current!.calls).toEqual([])
  })

  it('usuário com formato errado nem pergunta pro banco', async () => {
    await open()
    const form = addForm()
    type(form, 'a')
    await waitFor(() =>
      expect(within(form).getByRole('alert')).toHaveTextContent(/3 a 20/),
    )
    expect(asked('add')).toBeUndefined()
    noAccount(form)
    expect(within(form).getByRole('alert')).toHaveTextContent('')
  })
})

describe('quem usa seus cartões', () => {
  const listed = {
    people: [
      { id: 'p1', name: 'Prima', username: null, accepted: false },
      { id: 'p2', name: 'ana', username: 'ana', accepted: false },
      { id: 'p3', name: 'bia', username: 'bia', accepted: true },
    ],
  }
  afterEach(() => localStorage.removeItem('aerarium.perfil'))

  it('uma linha por pessoa, o Pai igual aos outros', async () => {
    answers.list = listed
    await open('/pessoas', 'Pai')
    const list = screen.getByRole('region', { name: 'Quem usa seus cartões' })
    expect(
      await within(list).findByRole('link', { name: /Prima/ }),
    ).toHaveTextContent('Só você vê')
    expect(within(list).getByRole('link', { name: /Pai/ })).toHaveTextContent(
      'Fica com o resto das faturas',
    )
    expect(within(list).getByRole('link', { name: /@ana/ })).toHaveTextContent(
      'Esperando aceitar',
    )
    expect(within(list).getByRole('link', { name: /@bia/ })).toHaveTextContent(
      'Vê só as compras marcadas',
    )
    expect(screen.queryByText(/Conta do Pai/)).toBeNull()
  })

  it('ninguém na lista: diz o que fazer', async () => {
    await open()
    expect(await screen.findByText(/Ninguém ainda/)).toBeVisible()
  })

  it('mostra quanto deve no mês e, depois, que pagou', async () => {
    const base = financeFixture()
    const invoice = base.invoices.find(
      (item) => item.cardId === 'c1' && item.month === '2026-09',
    )!
    const owing = {
      ...base,
      otherPerson: null,
      people: [{ id: 'p1', name: 'Prima' }],
      expenses: [
        ...base.expenses,
        {
          id: 'e-prima',
          invoiceId: invoice.id,
          description: 'Da Prima',
          amount: 1000 as never,
          spentOn: '2026-09-10' as never,
          categoryId: null,
          personId: 'p1',
        },
      ],
    }
    answers.list = { people: [listed.people[0]] }
    const { unmount } = renderApp('/pessoas', undefined, owing)
    const link = await screen.findByRole('link', { name: /Prima/ })
    expect(link).toHaveTextContent(/Te deve R\$\s10,00 em Setembro/)
    unmount()
    renderApp('/pessoas', undefined, {
      ...owing,
      incomes: [
        ...owing.incomes,
        {
          id: 'pago',
          monthId: base.months.find((item) => item.ref === '2026-09')!.id,
          month: '2026-09' as never,
          description: 'Prima pagou',
          amount: 1000 as never,
          kind: 'from_other' as const,
          sortOrder: 90,
          personId: 'p1',
        },
      ],
    })
    expect(
      await screen.findByRole('link', { name: /Prima/ }),
    ).toHaveTextContent('Pagou Setembro')
  })

  it('tocar na pessoa abre o mês dela, com as opções embaixo', async () => {
    answers.list = listed
    renderApp('/pessoas', undefined, {
      ...financeFixture(),
      otherPerson: null,
      people: [{ id: 'p1', name: 'Prima' }],
    })
    fireEvent.click(await screen.findByRole('link', { name: /Prima/ }))
    expect(
      within(
        await screen.findByRole('group', { name: 'Ver gastos de' }),
      ).getByRole('button', { name: 'Prima' }),
    ).toHaveAttribute('aria-pressed', 'true')
    expect(
      within(
        screen.getByRole('region', { name: 'Opções da pessoa' }),
      ).getByRole('button', { name: 'Remover da lista' }),
    ).toBeVisible()
  })

  it('tocar no Pai abre o mês dele, com as opções dele embaixo', async () => {
    await open('/pessoas', 'Pai')
    fireEvent.click(await screen.findByRole('link', { name: /Pai/ }))
    expect(
      within(
        await screen.findByRole('region', { name: 'Opções da pessoa' }),
      ).getByText('Fica com o resto das faturas.'),
    ).toBeVisible()
  })

  it('na lista: Remover em cada pessoa, com confirmação; o Pai não tem', async () => {
    answers.list = { people: [listed.people[0]] }
    await open('/pessoas', 'Pai')
    expect(screen.queryByRole('button', { name: 'Remover Pai' })).toBeNull()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Remover Prima' }),
    )
    expect(fake.current!.calls).toEqual([])
    fireEvent.click(
      screen.getByRole('button', { name: 'Toca de novo pra confirmar' }),
    )
    await waitFor(() =>
      expect(fake.current!.calls[0]).toMatchObject({
        table: 'people',
        op: 'delete',
        filters: [['id', 'p1']],
      }),
    )
    expect(await screen.findByText('Prima saiu da sua lista')).toBeVisible()
  })

  it('só com pagamentos: remove a pessoa e os pagamentos dela', async () => {
    answers.list = { people: [listed.people[0]] }
    const base = financeFixture()
    renderApp('/pessoas', undefined, {
      ...base,
      otherPerson: null,
      people: [{ id: 'p1', name: 'Prima' }],
      incomes: [
        ...base.incomes,
        {
          id: 'pix-prima',
          monthId: 'm9',
          month: '2026-09' as never,
          description: 'Prima pagou',
          amount: 1000 as never,
          kind: 'from_other' as const,
          sortOrder: 9,
          personId: 'p1',
        },
      ],
    })
    fireEvent.click(
      await screen.findByRole('button', { name: 'Remover Prima' }),
    )
    fireEvent.click(
      screen.getByRole('button', { name: 'Toca de novo pra confirmar' }),
    )
    await waitFor(() =>
      expect(
        fake.current!.calls.map((call) => `${call.table}:${call.op}`),
      ).toEqual(['incomes:delete', 'people:delete']),
    )
    expect(fake.current!.calls[0]!.filters).toEqual([
      ['person_id', 'p1'],
      ['kind', 'from_other'],
    ])
  })

  it('ainda deve: diz quanto e de que mês, e não tira', async () => {
    answers.list = { people: [listed.people[0]] }
    const base = financeFixture()
    renderApp('/pessoas', undefined, {
      ...base,
      otherPerson: null,
      people: [{ id: 'p1', name: 'Prima' }],
      expenses: [
        ...base.expenses,
        {
          ...base.expenses[0]!,
          id: 'da-prima',
          personId: 'p1',
        },
      ],
    })
    fireEvent.click(
      await screen.findByRole('button', { name: 'Remover Prima' }),
    )
    fireEvent.click(
      screen.getByRole('button', { name: 'Toca de novo pra confirmar' }),
    )
    expect(await screen.findByText(/^Prima ainda te deve R\$/)).toBeVisible()
    expect(fake.current!.calls).toEqual([])
  })

  it('já pagou tudo: sai da lista, e o que comprou continua lá', async () => {
    answers.list = { people: [listed.people[0]] }
    const base = financeFixture()
    const bought = { ...base.expenses[0]!, id: 'da-prima', personId: 'p1' }
    const invoice = base.invoices.find((item) => item.id === bought.invoiceId)!
    renderApp('/pessoas', undefined, {
      ...base,
      otherPerson: null,
      people: [{ id: 'p1', name: 'Prima' }],
      expenses: [...base.expenses, bought],
      incomes: [
        ...base.incomes,
        {
          id: 'pagou',
          monthId: invoice.monthId,
          month: invoice.month,
          description: 'Prima pagou',
          amount: bought.amount,
          kind: 'from_other',
          personId: 'p1',
          sortOrder: 9,
        },
      ],
    })
    fireEvent.click(
      await screen.findByRole('button', { name: 'Remover Prima' }),
    )
    fireEvent.click(
      screen.getByRole('button', { name: 'Toca de novo pra confirmar' }),
    )
    expect(await screen.findByText('Prima saiu da sua lista')).toBeVisible()
    // Only a date on the person: no purchase and no payment is touched.
    expect(fake.current!.calls).toEqual([
      expect.objectContaining({
        table: 'people',
        op: 'update',
        payload: { archived_at: expect.any(String) },
      }),
    ])
  })

  it('remover pede confirmação e volta pra lista', async () => {
    localStorage.setItem('aerarium.perfil', 'p1')
    answers.list = { people: [listed.people[0]] }
    renderApp('/meses/2026-09', undefined, {
      ...financeFixture(),
      otherPerson: null,
      people: [{ id: 'p1', name: 'Prima' }],
    })
    fireEvent.click(
      await screen.findByRole('button', { name: 'Remover da lista' }),
    )
    expect(fake.current!.calls).toEqual([])
    fireEvent.click(
      screen.getByRole('button', { name: 'Toca de novo pra confirmar' }),
    )
    await waitFor(() =>
      expect(fake.current!.calls[0]).toMatchObject({
        table: 'people',
        op: 'delete',
        filters: [['id', 'p1']],
      }),
    )
    expect(
      await screen.findByRole('heading', { name: 'Pessoas' }),
    ).toBeVisible()
  })
})

describe('convites que você recebeu', () => {
  const invited = { person_id: 'p9', from_name: '@caio', accepted: false }

  it('em Meses: aceita com um toque, sem ir pros Ajustes', async () => {
    answers.invitations = { invitations: [invited] }
    await open('/meses/2026-09')
    const banner = await screen.findByRole('region', { name: 'Convite' })
    expect(banner).toHaveTextContent('@caio quer te adicionar.')
    fireEvent.click(within(banner).getByRole('button', { name: 'Aceitar' }))
    await waitFor(() =>
      expect(asked('answer')).toEqual({
        action: 'answer',
        person: 'p9',
        accept: true,
      }),
    )
  })

  it('em Meses: recusar pede confirmação', async () => {
    answers.invitations = { invitations: [invited] }
    await open('/meses/2026-09')
    const banner = await screen.findByRole('region', { name: 'Convite' })
    fireEvent.click(within(banner).getByRole('button', { name: 'Recusar' }))
    expect(asked('answer')).toBeUndefined()
    fireEvent.click(
      within(banner).getByRole('button', {
        name: 'Toca de novo pra confirmar',
      }),
    )
    await waitFor(() =>
      expect(asked('answer')).toEqual({
        action: 'answer',
        person: 'p9',
        accept: false,
      }),
    )
  })

  it('sem convite, ou já aceito, Meses fica igual', async () => {
    await open('/meses/2026-09')
    expect(screen.queryByRole('region', { name: 'Convite' })).toBeNull()
    answers.invitations = { invitations: [{ ...invited, accepted: true }] }
    await open('/meses/2026-09')
    expect(screen.queryByRole('region', { name: 'Convite' })).toBeNull()
  })

  const copy = {
    cards: [],
    expenses: [],
    plans: [],
    rests: [],
    categories: [],
    paidBack: [],
  }
  const row = {
    owner_id: 'o1',
    person_id: 'p9',
    owner_name: '@caio',
    pix_key: null,
    pix_bank: null,
    data: copy,
  }

  it('em Pessoas: aceitar leva os cartões pra lista', async () => {
    answers.invitations = { invitations: [invited] }
    await open()
    const list = await screen.findByRole('region', { name: 'Convites' })
    expect(
      screen.queryByRole('region', { name: 'Cartões que você acompanha' }),
    ).toBeNull()
    fake.current!.tableResults.shares = [row]
    fireEvent.click(within(list).getByRole('button', { name: 'Aceitar' }))
    await waitFor(() =>
      expect(asked('answer')).toEqual({
        action: 'answer',
        person: 'p9',
        accept: true,
      }),
    )
    expect(
      within(
        await screen.findByRole('region', {
          name: 'Cartões que você acompanha',
        }),
      ).getByRole('link', { name: /Cartões do @caio/ }),
    ).toHaveAttribute('href', '/compartilhado?de=o1')
  })

  it('em Pessoas: recusar pede confirmação', async () => {
    answers.invitations = { invitations: [invited] }
    await open()
    const list = await screen.findByRole('region', { name: 'Convites' })
    fireEvent.click(within(list).getByRole('button', { name: 'Recusar' }))
    expect(asked('answer')).toBeUndefined()
    fireEvent.click(
      within(list).getByRole('button', { name: 'Toca de novo pra confirmar' }),
    )
    await waitFor(() =>
      expect(asked('answer')).toEqual({
        action: 'answer',
        person: 'p9',
        accept: false,
      }),
    )
  })

  it('já aceito: sai de dentro dos cartões, e volta pra Pessoas', async () => {
    answers.invitations = { invitations: [{ ...invited, accepted: true }] }
    fake.current!.tableResults.shares = [row]
    await open('/compartilhado')
    fireEvent.click(
      await screen.findByRole('button', { name: 'Sair da lista de @caio' }),
    )
    expect(asked('answer')).toBeUndefined()
    fake.current!.tableResults.shares = []
    fireEvent.click(
      screen.getByRole('button', { name: 'Toca de novo pra confirmar' }),
    )
    await waitFor(() =>
      expect(asked('answer')).toEqual({
        action: 'answer',
        person: 'p9',
        accept: false,
      }),
    )
    expect(
      await screen.findByRole('heading', { name: 'Pessoas' }),
    ).toBeVisible()
    await waitFor(() =>
      expect(
        screen.queryByRole('link', { name: /Cartões do @caio/ }),
      ).toBeNull(),
    )
  })

  it('o Pai, que não foi convidado, não tem como sair', async () => {
    fake.current!.tableResults.shares = [{ ...row, person_id: null }]
    await open('/compartilhado')
    await screen.findByRole('heading', { name: 'Cartões do @caio' })
    expect(screen.queryByRole('button', { name: /Sair da lista/ })).toBeNull()
  })

  it('aceito, mas sem cópia: ainda dá pra sair por Pessoas', async () => {
    answers.invitations = { invitations: [{ ...invited, accepted: true }] }
    await open()
    const list = await screen.findByRole('region', {
      name: 'Cartões que você acompanha',
    })
    expect(within(list).getByText('Nada por enquanto')).toBeVisible()
    fireEvent.click(within(list).getByRole('button', { name: 'Sair' }))
    fireEvent.click(
      within(list).getByRole('button', { name: 'Toca de novo pra confirmar' }),
    )
    await waitFor(() =>
      expect(asked('answer')).toEqual({
        action: 'answer',
        person: 'p9',
        accept: false,
      }),
    )
  })
})

describe('compras das pessoas da lista', () => {
  const vini = { id: 'vini', name: 'Vini' }
  const withVini = () => {
    const finance = financeFixture()
    const invoice = finance.invoices.find(
      (item) => item.cardId === 'c1' && item.month === '2026-09',
    )!
    return {
      finance: {
        ...finance,
        otherPerson: 'Pai',
        people: [vini],
        expenses: [
          ...finance.expenses,
          {
            id: 'do-vini',
            invoiceId: invoice.id,
            description: 'Compra do Vini',
            amount: 16151 as never,
            spentOn: '2026-09-10' as never,
            categoryId: null,
            personId: 'vini',
          },
        ],
      },
      plain: finance,
    }
  }

  it('não muda o disponível; aparece na linha da fatura com o nome', async () => {
    const { finance, plain } = withVini()
    const first = renderApp('/meses/2026-09', undefined, plain)
    await settle()
    const before = screen.getByRole('region', {
      name: 'Resumo do mês',
    }).textContent
    first.unmount()
    renderApp('/meses/2026-09', undefined, finance)
    await settle()
    expect(
      screen.getByRole('region', { name: 'Resumo do mês' }).textContent,
    ).toBe(before)
    expect(screen.getByText(/^Vini R\$\s161,51$/)).toBeVisible()
  })

  it('o cartão mostra a parte dele e a compra com etiqueta, pra editar', async () => {
    renderApp('/cartoes?mes=2026-09&cartao=c1', undefined, withVini().finance)
    await settle()
    expect(screen.getByText('Parte de Vini')).toBeVisible()
    const row = screen.getByRole('button', { name: /Compra do Vini/ })
    expect(within(row).getByText('Vini')).toBeVisible()
    fireEvent.click(row)
    const form = dialog('Editar gasto')
    expect(within(form).getByRole('button', { name: 'Vini' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    fireEvent.click(within(form).getByRole('button', { name: 'Meu' }))
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar' }))
    await waitFor(() =>
      expect(fake.current!.calls[0]).toMatchObject({
        table: 'invoice_expenses',
        op: 'update',
        payload: { for_other: false, person_id: null },
      }),
    )
  })

  it('o Lançar lista a pessoa e grava de quem é', async () => {
    renderApp('/meses/2026-09', undefined, withVini().finance)
    await settle()
    fireEvent.click(
      screen.getByRole('button', { name: 'Lançar gasto ou entrada' }),
    )
    const form = dialog('Lançar')
    fireEvent.change(within(form).getByLabelText('Valor'), {
      target: { value: '161,51' },
    })
    fireEvent.change(within(form).getByLabelText('Descrição'), {
      target: { value: 'Compra do Vini' },
    })
    fireEvent.click(within(form).getByRole('button', { name: 'Vini' }))
    fireEvent.click(within(form).getByRole('button', { name: 'Lançar' }))
    await waitFor(() => {
      const insert = fake.current!.calls.find(
        (item) => item.table === 'invoice_expenses' && item.op === 'insert',
      )
      expect(JSON.stringify(insert?.payload)).toContain('"person_id":"vini"')
      expect(JSON.stringify(insert?.payload)).toContain('"for_other":false')
    })
  })

  it('sem ninguém além de você, não pergunta de quem é', async () => {
    renderApp('/meses/2026-09', undefined, {
      ...financeFixture(),
      otherPerson: null,
      people: [],
    })
    await settle()
    fireEvent.click(
      screen.getByRole('button', { name: 'Lançar gasto ou entrada' }),
    )
    expect(within(dialog('Lançar')).queryByText('De quem')).toBeNull()
  })

  it('o seletor lista todo mundo e mostra só o que é da pessoa', async () => {
    localStorage.removeItem('aerarium.perfil')
    renderApp('/meses/2026-09', undefined, withVini().finance)
    await settle()
    const seletor = screen.getByRole('group', { name: 'Ver gastos de' })
    for (const name of ['Eu', 'Pai', 'Vini'])
      expect(within(seletor).getByRole('button', { name })).toBeVisible()
    fireEvent.click(within(seletor).getByRole('button', { name: 'Vini' }))
    const resumo = screen.getByRole('region', { name: 'Resumo de Vini' })
    expect(resumo).toHaveTextContent(/Gastos de Vini em Setembro/)
    expect(resumo).toHaveTextContent(/R\$\s161,51/)
    fireEvent.click(within(seletor).getByRole('button', { name: 'Eu' }))
    localStorage.removeItem('aerarium.perfil')
  })

  it('na sua visão: Vini te deve, e Vini pagou grava de quem veio', async () => {
    localStorage.removeItem('aerarium.perfil')
    renderApp('/meses/2026-09', undefined, withVini().finance)
    await settle()
    const bloco = screen.getByRole('region', { name: 'O que Vini te deve' })
    expect(bloco).toHaveTextContent(/R\$\s161,51/)
    fireEvent.click(within(bloco).getByRole('button', { name: 'Vini pagou' }))
    await waitFor(() => {
      const insert = fake.current!.calls.find(
        (item) => item.table === 'incomes' && item.op === 'insert',
      )
      expect(insert?.payload).toMatchObject({
        kind: 'from_other',
        person_id: 'vini',
      })
    })
  })

  it('sem ninguém além de você: só Eu e o +, pra poder adicionar', async () => {
    renderApp('/meses/2026-09', undefined, {
      ...financeFixture(),
      otherPerson: null,
      people: [],
    })
    await settle()
    const group = screen.getByRole('group', { name: 'Ver gastos de' })
    expect(
      within(group)
        .getAllByRole('button')
        .map((item) => item.textContent),
    ).toEqual(['Eu'])
    expect(
      within(group).getByRole('link', { name: 'Pessoas' }),
    ).toHaveAttribute('href', '/pessoas')
  })

  it('sem nenhum mês criado, o + também aparece', async () => {
    renderApp('/meses', undefined, {
      ...financeFixture(),
      otherPerson: null,
      people: [],
      months: [],
    })
    await settle()
    expect(screen.getByText('Nenhum mês ainda')).toBeVisible()
    expect(
      within(screen.getByRole('group', { name: 'Ver gastos de' })).getByRole(
        'link',
        { name: 'Pessoas' },
      ),
    ).toHaveAttribute('href', '/pessoas')
  })

  it('compra que o app ainda não viu: sai da lista sem apagar', async () => {
    answers.list = {
      people: [{ id: 'vini', name: 'Vini', username: null, accepted: false }],
    }
    localStorage.setItem('aerarium.perfil', 'vini')
    renderApp('/meses/2026-09', undefined, {
      ...financeFixture(),
      otherPerson: null,
      people: [vini],
    })
    fake.current!.failNext('23503')
    fireEvent.click(
      await screen.findByRole('button', { name: 'Remover da lista' }),
    )
    fireEvent.click(
      screen.getByRole('button', { name: 'Toca de novo pra confirmar' }),
    )
    expect(await screen.findByText('Vini saiu da sua lista')).toBeVisible()
    expect(fake.current!.calls.at(-1)).toMatchObject({
      table: 'people',
      op: 'update',
      payload: { archived_at: expect.any(String) },
    })
    localStorage.removeItem('aerarium.perfil')
  })
})

describe('o Pai na lista', () => {
  it('fora dos Ajustes: as abas são Geral e Conta', async () => {
    await open('/config', 'Pai')
    expect(
      within(screen.getByRole('navigation', { name: 'Partes dos ajustes' }))
        .getAllByRole('link')
        .map((item) => item.textContent),
    ).toEqual(['Geral', 'Conta'])
  })

  it('quem não é o dono do banco só vê o nome', async () => {
    await open('/pessoas', 'Pai')
    const list = screen.getByRole('region', { name: 'Quem usa seus cartões' })
    expect(within(list).getByText('Pai')).toBeVisible()
    expect(
      within(list).queryByRole('checkbox', {
        name: 'Alguém fica com o resto das faturas',
      }),
    ).toBeNull()
  })
})

describe('onde fica', () => {
  it('os Ajustes têm só uma porta; o usuário fica em Pessoas', async () => {
    await open('/config')
    expect(
      screen.getByRole('link', { name: /Seu usuário, convites/ }),
    ).toHaveAttribute('href', '/pessoas')
    expect(screen.queryByRole('region', { name: 'Seu usuário' })).toBeNull()
  })

  it('a Conta não tem mais o usuário', async () => {
    await open('/config?aba=conta')
    expect(screen.queryByRole('region', { name: 'Seu usuário' })).toBeNull()
  })

  it('o + do seletor abre as pessoas', async () => {
    await open('/meses/2026-09', 'Pai')
    expect(
      within(screen.getByRole('group', { name: 'Ver gastos de' })).getByRole(
        'link',
        { name: 'Pessoas' },
      ),
    ).toHaveAttribute('href', '/pessoas')
  })
})

describe('quem aceitou vê só o que é dele', () => {
  const finance = () => {
    const base = financeFixture()
    const invoice = base.invoices.find(
      (item) => item.cardId === 'c1' && item.month === '2026-09',
    )!
    const row = (
      id: string,
      description: string,
      extra: { forOther?: boolean; personId?: string },
    ) => ({
      id,
      invoiceId: invoice.id,
      description,
      amount: 1000 as never,
      spentOn: '2026-09-10' as never,
      categoryId: null,
      ...extra,
    })
    return {
      ...base,
      otherPerson: 'Pai',
      people: [
        { id: 'vini', name: 'Vini' },
        { id: 'ana', name: 'Ana' },
      ],
      expenses: [
        row('do-pai', 'Compra do Pai', { forOther: true }),
        row('do-vini', 'Compra do Vini', { personId: 'vini' }),
        row('da-ana', 'Compra da Ana', { personId: 'ana' }),
      ],
      incomes: [
        ...base.incomes,
        {
          id: 'p1',
          monthId: base.months[0]!.id,
          month: invoice.month,
          description: 'Vini pagou',
          amount: 500 as never,
          kind: 'from_other' as const,
          sortOrder: 90,
          personId: 'vini',
        },
      ],
    }
  }
  const names = (copy: { expenses: { description: string }[] }) =>
    copy.expenses.map((item) => item.description).sort()

  it('a cópia de cada um não traz nada de outra pessoa', () => {
    const data = finance()
    const pai = shareData(data)
    const vini = shareData(data, 'vini')
    const ana = shareData(data, 'ana')
    expect(names(vini)).toEqual(['Compra do Vini'])
    expect(names(ana)).toEqual(['Compra da Ana'])
    expect(names(pai)).not.toContain('Compra do Vini')
    expect(names(pai)).not.toContain('Compra da Ana')
    // Someone in the list has no rest of invoice, and sees only their payments.
    expect(vini.rests).toEqual([])
    expect(vini.forPerson).toBe('vini')
    expect(pai).not.toHaveProperty('forPerson')
    expect(vini.paidBack).toEqual([
      { month: '2026-09', amount: '5.00', cardId: null },
    ])
    expect(ana.paidBack).toEqual([])
    expect(pai.paidBack).toEqual([])
    expect(canonical(vini)).not.toContain('Compra do Pai')
    expect(canonical(vini)).not.toContain('Compra da Ana')
  })

  it('o app grava cada cópia só na linha daquela pessoa', async () => {
    fake.current!.tableResults.shares = [
      {
        viewer_id: 'conta-pai',
        person_id: null,
        viewer_email: 'p@x.test',
        owner_name: 'Caio',
        data: {},
      },
      {
        viewer_id: 'conta-vini',
        person_id: 'vini',
        viewer_email: 'v@x.test',
        owner_name: 'Caio',
        data: {},
      },
    ]
    renderApp('/meses/2026-09', undefined, finance())
    await waitFor(
      () =>
        expect(
          fake.current!.calls.filter((item) => item.table === 'shares'),
        ).toHaveLength(2),
      { timeout: 3000 },
    )
    const writes = fake.current!.calls.filter((item) => item.table === 'shares')
    const of = (viewer: string) =>
      writes.find((item) =>
        item.filters.some(
          ([key, value]) => key === 'viewer_id' && value === viewer,
        ),
      )?.payload as { data: { expenses: { description: string }[] } }
    expect(names(of('conta-vini').data)).toEqual(['Compra do Vini'])
    expect(names(of('conta-pai').data)).not.toContain('Compra do Vini')
    expect(names(of('conta-pai').data)).toContain('Compra do Pai')
    // No write without saying whose row it is.
    for (const item of writes)
      expect(item.filters.map(([key]) => key)).toEqual(
        expect.arrayContaining(['owner_id', 'viewer_id']),
      )
  })

  it('o ajuste do Pai olha só a linha dele', async () => {
    fake.current!.tableResults.shares = [
      {
        viewer_id: 'conta-vini',
        person_id: 'vini',
        viewer_email: 'vini@x.test',
        owner_name: 'Caio',
        data: {},
      },
    ]
    renderApp('/pessoas', undefined, finance())
    await settle()
    expect(screen.queryByText(/vini@x\.test/)).toBeNull()
  })

  it('alguém aceita com seu app aberto: a cópia sai sem recarregar', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      fake.current!.tableResults.shares = []
      renderApp('/meses/2026-09', undefined, finance())
      await act(() => vi.advanceTimersByTimeAsync(2000))
      expect(
        fake.current!.calls.filter((item) => item.table === 'shares'),
      ).toEqual([])
      fake.current!.tableResults.shares = [
        {
          viewer_id: 'conta-vini',
          person_id: 'vini',
          viewer_email: 'v@x.test',
          owner_name: 'Caio',
          data: {},
        },
      ]
      await act(() => vi.advanceTimersByTimeAsync(62_000))
      const writes = fake.current!.calls.filter(
        (item) => item.table === 'shares',
      )
      expect(writes).toHaveLength(1)
      expect(
        names(
          (writes[0]!.payload as { data: Parameters<typeof names>[0] }).data,
        ),
      ).toEqual(['Compra do Vini'])
    } finally {
      vi.useRealTimers()
    }
  })

  const fromOwner = {
    owner_id: 'o1',
    owner_name: '@caio',
    pix_key: null,
    pix_bank: null,
    data: {
      cards: [],
      expenses: [],
      plans: [],
      rests: [],
      categories: [],
      paidBack: [],
    },
  }
  const invite = { person_id: 'p1', from_name: '@caio', accepted: false }

  it('aceitar em Meses: a entrada aparece na hora', async () => {
    answers.invitations = { invitations: [invite] }
    fake.current!.tableResults.shares = []
    renderApp('/meses/2026-09', undefined, {
      ...financeFixture(),
      otherPerson: null,
      people: [],
    })
    const banner = await screen.findByRole('region', { name: 'Convite' })
    expect(screen.queryByRole('link', { name: /Cartões do @caio/ })).toBeNull()
    fake.current!.tableResults.shares = [fromOwner]
    fireEvent.click(within(banner).getByRole('button', { name: 'Aceitar' }))
    expect(
      await screen.findByRole('link', { name: /Cartões do @caio/ }),
    ).toBeVisible()
  })

  it('quem aceitou recebe as compras novas em até um minuto', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      fake.current!.tableResults.shares = [fromOwner]
      renderApp('/meses/2026-09', undefined, {
        ...financeFixture(),
        otherPerson: null,
        people: [],
      })
      await act(() => vi.advanceTimersByTimeAsync(1000))
      expect(
        screen.getByRole('link', { name: /Cartões do @caio/ }),
      ).toHaveTextContent('Nada por enquanto')
      const card = {
        id: 'c1',
        name: 'Revolut',
        color: null,
        bank: null,
        sortOrder: 0,
      }
      fake.current!.tableResults.shares = [
        {
          ...fromOwner,
          data: {
            ...fromOwner.data,
            cards: [card],
            expenses: [
              {
                id: 'e1',
                cardId: 'c1',
                month: '2026-11',
                description: 'Compra',
                note: null,
                amount: '2.32',
                spentOn: '2026-11-03',
                occurredAt: null,
                categoryId: null,
              },
            ],
          },
        },
      ]
      await act(() => vi.advanceTimersByTimeAsync(61_000))
      expect(
        screen.getByRole('link', { name: /Cartões do @caio/ }),
      ).not.toHaveTextContent('Nada por enquanto')
    } finally {
      vi.useRealTimers()
    }
  })

  it('sem ninguém te adicionando, não fica perguntando pro banco', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const from = fake.current!.client.from
      const asks: string[] = []
      fake.current!.client.from = ((table: string) => {
        asks.push(table)
        return from(table)
      }) as typeof from
      renderApp('/meses/2026-09', undefined, {
        ...financeFixture(),
        otherPerson: null,
        people: [],
      })
      await act(() => vi.advanceTimersByTimeAsync(1000))
      const before = asks.filter((table) => table === 'shares').length
      await act(() => vi.advanceTimersByTimeAsync(130_000))
      expect(asks.filter((table) => table === 'shares').length).toBe(before)
    } finally {
      vi.useRealTimers()
    }
  })

  it('adicionado por dois donos: uma entrada pra cada', async () => {
    const copy = {
      cards: [],
      expenses: [],
      plans: [],
      rests: [],
      categories: [],
      paidBack: [],
    }
    fake.current!.tableResults.shares = [
      {
        owner_id: 'o1',
        owner_name: '@caio',
        pix_key: null,
        pix_bank: null,
        data: copy,
      },
      {
        owner_id: 'o2',
        owner_name: '@ana',
        pix_key: null,
        pix_bank: null,
        data: copy,
      },
    ]
    renderApp('/meses/2026-09', undefined, {
      ...financeFixture(),
      otherPerson: null,
      people: [],
    })
    expect(
      await screen.findByRole('link', { name: /Cartões do @caio/ }),
    ).toHaveAttribute('href', '/compartilhado?de=o1')
    expect(
      screen.getByRole('link', { name: /Cartões do @ana/ }),
    ).toHaveAttribute('href', '/compartilhado?de=o2')
  })
})
