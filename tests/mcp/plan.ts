import assert from 'node:assert/strict'
import postgres from 'npm:postgres@3.4.5'
import type { BankGateway } from '../../supabase/functions/mcp/bank.ts'
import { server } from '../../supabase/functions/mcp/server.ts'
import { manage } from '../../supabase/functions/_shared/mcpSecurity.ts'

// Purchases in installments against the local Postgres (rolled back).
const now = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
}).format(new Date())
/** The month `count` away from today's. */
const at = (count: number) => {
  const index = Number(now.slice(0, 4)) * 12 + Number(now.slice(5, 7)) - 1
  const value = index + count
  return `${Math.floor(value / 12)}-${String((value % 12) + 1).padStart(2, '0')}`
}

Deno.test('MCP • installment purchases, rollback', async (t) => {
  const url = Deno.env.get('MCP_TEST_DB')!
  assert.equal(new URL(url).host, '127.0.0.1:54322')
  const db = postgres(url, { prepare: false, max: 1 })
  const rollback = new Error('rollback')
  try {
    await db.begin(async (sql) => {
      const user = crypto.randomUUID(),
        other = crypto.randomUUID()
      await sql`insert into auth.users(id) values (${user}),(${other})`
      // Three months exist; the plans go past them.
      const months =
        await sql`insert into public.months(user_id,ref) values(${user},${at(0) + '-01'}),(${user},${at(1) + '-01'}),(${user},${at(2) + '-01'}),(${user},${at(-1) + '-01'}),(${other},${at(0) + '-01'}) returning id`
      const [card, second, foreign] =
        await sql`insert into public.cards(user_id,name,sort_order) values(${user},'Alfa',0),(${user},'Beta',1),(${other},'Outro',0) returning id`
      const [category] =
        await sql`insert into public.categories(user_id,name,color) values(${user},'Casa','#abcdef') returning id`
      await sql`insert into public.user_settings(user_id,other_person,other_bank_until,bank_purchases) values(${user},'Pai','2100-01-01',false)`
      // Beta's last month is paid.
      await sql`insert into public.invoices(user_id,month_id,card_id) values(${user},${months[3].id},${second.id})`
      await sql`update public.invoices set paid=true where user_id=${user} and card_id=${second.id}`

      // The bank has this month's installment of what is launched below.
      await sql`insert into public.bank_accounts(user_id,pluggy_account_id,item_id,name,card_id) values(${user},'acc','item','Cartão',${card.id})`
      const bank: BankGateway = {
        ready: true,
        items: ['item'],
        read: () =>
          Promise.resolve([
            {
              itemId: 'item',
              status: 'UPDATED',
              lastUpdatedAt: new Date().toISOString(),
              asked: false,
              busy: false,
              data: {
                accounts: [
                  {
                    id: 'acc',
                    itemId: 'item',
                    name: 'Cartão',
                    number: null,
                    closeDate: null,
                    dueDate: null,
                    creditLimit: null,
                    availableLimit: null,
                    balance: null,
                  },
                ],
                transactions: [
                  {
                    id: 'tx',
                    accountId: 'acc',
                    description: 'JOALHERIA 01/10',
                    amount: 129,
                    date: at(0) + '-10T15:00:00.000Z',
                    pending: true,
                    installmentNumber: 1,
                    totalInstallments: 10,
                    totalAmount: null,
                    billId: null,
                  },
                ],
                bills: [],
              },
            },
          ]),
      }
      const serve = server(
        Object.assign(sql, { begin: sql.savepoint }) as unknown as postgres.Sql,
        false,
        () => true,
        bank,
      )
      const issue = async (owner: string, scopes: string[]) =>
        (
          await manage(sql, owner, {
            action: 'create',
            name: 'Teste',
            days: null,
            scopes,
          })
        ).token as string
      const token = await issue(user, ['read', 'write', 'delete']),
        reader = await issue(user, ['read']),
        writer = await issue(user, ['read', 'write'])
      const send = async (method: string, params: unknown, pat: string) => {
        await sql`delete from private.mcp_limits`
        const response = await serve(
          new Request('https://localhost/mcp', {
            method: 'POST',
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
            headers: {
              'content-type': 'application/json',
              authorization: 'Bearer ' + pat,
            },
          }),
        )
        return (await response.json()).result
      }
      const use = async (
        name: string,
        args: unknown = {},
        pat = token,
        fail = false,
      ) => {
        const result = await send('tools/call', { name, arguments: args }, pat)
        const text = result.content[0].text
        assert.equal(result.isError, fail, name + ' ' + text)
        if (fail) assert.doesNotMatch(text, /Não consegui concluir/)
        return fail ? text : JSON.parse(text)
      }
      const make = 'criar_parcelado',
        convert = 'converter_em_parcelado'
      const joias = {
        descricao: 'Joalheria',
        cartao_id: card.id,
        de_quem: 'eu',
        categoria_id: category.id,
        mes_primeira_parcela: at(0),
        numero_parcelas: 10,
        valor_parcela: 12900,
        confirmado: true,
      }
      const spent = async (count: number) =>
        (await use('resumo_mensal', { mes: at(count) })).saidas
      const plans = async () =>
        (
          await sql`select count(*)::int as n from public.installment_plans where user_id=${user}`
        )[0].n
      type Line = {
        id: string
        tipo: string
        valor: number
        descricao: string
        categoria_id: string | null
        de_quem: string
        parcela: Record<string, number> | null
      }
      const listed = async (count: number): Promise<Line[]> =>
        (await use('listar_lancamentos', { mes: at(count) })).lancamentos

      await t.step('By installment: every month shows its own', async () => {
        const done = await use(make, joias)
        assert.deepEqual(done, {
          id: done.id,
          tipo: 'parcelado',
          descricao: 'Joalheria',
          cartao_id: card.id,
          cartao: 'Alfa',
          de_quem: 'eu',
          numero_parcelas: 10,
          valor_parcela: 12900,
          valor_ultima_parcela: 12900,
          valor_total: 129000,
          primeira_parcela: at(0),
          ultima_parcela: at(9),
          ok: true,
        })
        for (const count of [0, 1, 2]) {
          assert.equal(await spent(count), 12900)
          const { faturas } = await use('faturas', { mes: at(count) })
          assert.deepEqual(
            faturas.map((row: { cartao_id: string; total: number }) => [
              row.cartao_id,
              row.total,
            ]),
            [[card.id, 12900]],
          )
          const lines = await listed(count)
          assert.equal(lines.length, 1)
          assert.equal(lines[0].id, done.id)
          assert.equal(lines[0].tipo, 'parcela')
          assert.deepEqual(lines[0].parcela, {
            atual: count + 1,
            total: 10,
            nao_pagas: 10,
            valor_nao_pago: 129000,
          })
        }
        // No month was made for it, and a new one brings its installment.
        assert.equal((await use('cadastros')).meses.length, 4)
        await use('criar_mes', { mes: at(3), confirmado: true })
        assert.equal(await spent(3), 12900)
        assert.equal((await listed(3))[0].parcela?.atual, 4)
      })

      await t.step('The bank bill knows it, once', async () => {
        const bill = await use('fatura_banco', {
          cartao_id: card.id,
          mes: at(0),
        })
        assert.equal(bill.lancamentos.length, 1)
        assert.equal(bill.lancamentos[0].situacao, 'lancado')
        assert.equal(bill.lancamentos[0].no_aerarium.tipo, 'parcela')
        assert.deepEqual(bill.so_no_aerarium, [])
      })

      await t.step('By total: the last one takes the cents', async () => {
        const args = {
          ...joias,
          descricao: 'Do Pai',
          de_quem: 'pai',
          categoria_id: undefined,
          valor_parcela: undefined,
          valor_total: 10000,
          numero_parcelas: 3,
          chave_idempotencia: 'uma vez',
        }
        const count = await plans()
        const done = await use(make, args)
        assert.deepEqual(
          [done.valor_parcela, done.valor_ultima_parcela, done.valor_total],
          [3333, 3334, 10000],
        )
        assert.deepEqual(await use(make, args), done)
        assert.equal(await plans(), count + 1)
        assert.match(
          await use(make, { ...args, valor_total: 20000 }, token, true),
          /idempotência/,
        )
        // His, not in the owner's outflows.
        assert.equal(await spent(0), 12900)
        assert.equal(
          (await use('resumo_mensal', { mes: at(2) })).pai_deve,
          3334,
        )
        const line = (await listed(0)).find((row) => row.id === done.id)
        assert.equal(line?.de_quem, 'pai')
      })

      await t.step('What is refused saves nothing', async () => {
        const count = await plans()
        const refuse = async (
          changes: Record<string, unknown>,
          message: RegExp,
        ) =>
          assert.match(
            await use(make, { ...joias, ...changes }, token, true),
            message,
          )
        await refuse({ valor_total: 100000 }, /não batem/)
        await refuse({ valor_parcela: undefined }, /valor_parcela ou/)
        await refuse({ valor_parcela: undefined, valor_total: 9 }, /um centavo/)
        for (const valor_parcela of [0, -5, 1.5, '100'])
          await refuse({ valor_parcela }, /valor_parcela/)
        for (const numero_parcelas of [1, 49, 2.5])
          await refuse({ numero_parcelas }, /numero_parcelas/)
        await refuse({ mes_primeira_parcela: '2027-13' }, /mes_primeira/)
        await refuse({ mes_primeira_parcela: at(25) }, /janela/)
        await refuse({ cartao_id: foreign.id }, /Cartão não encontrado/)
        await refuse({ categoria_id: crypto.randomUUID() }, /Categoria/)
        await refuse({ confirmado: false }, /confirmado/)
        await refuse({ user_id: other }, /extras/)
        await refuse(
          { cartao_id: second.id, mes_primeira_parcela: at(-1) },
          /já está paga/,
        )
        assert.match(await use(make, joias, reader, true), /sem permissão/)
        await sql`update public.user_settings set bank_purchases=true where user_id=${user}`
        await refuse({}, /importa as compras/)
        await sql`update public.user_settings set bank_purchases=false where user_id=${user}`
        assert.equal(await plans(), count)
      })

      await t.step('Both values, when they agree', async () => {
        const done = await use(make, {
          ...joias,
          cartao_id: second.id,
          mes_primeira_parcela: at(20),
          numero_parcelas: 3,
          valor_parcela: 3333,
          valor_total: 10000,
        })
        assert.equal(done.valor_total, 10000)
        assert.equal(done.ultima_parcela, at(22))
      })

      await t.step('A purchase becomes a plan, or nothing does', async () => {
        const before = [await spent(0), await spent(1)]
        const whole = await use('criar_lancamento', {
          tipo: 'compra',
          descricao: 'Sofá inteiro',
          valor: 60000,
          mes: at(0),
          cartao_id: card.id,
          categoria_id: category.id,
          de_quem: 'eu',
          confirmado: true,
        })
        assert.equal(await spent(0), before[0] + 60000)
        const args = {
          ...joias,
          confirmado: undefined,
          categoria_id: undefined,
          descricao: 'Sofá',
          valor_parcela: undefined,
          valor_total: 60000,
          numero_parcelas: 6,
          id: whole.id,
          mes: at(0),
          confirmacao: 'pode remover',
          chave_idempotencia: 'converter',
        }
        const count = await plans()
        const kept = async () => {
          assert.equal(await plans(), count)
          assert.equal(await spent(0), before[0] + 60000)
        }
        for (const confirmacao of [undefined, 'sim', 'Pode remover'])
          assert.match(
            await use(convert, { ...args, confirmacao }, token, true),
            /confirmacao/,
          )
        assert.match(await use(convert, args, writer, true), /sem permissão/)
        assert.match(await use(convert, args, reader, true), /sem permissão/)
        // The plan fails after the launch was removed: it comes back.
        await use(convert, { ...args, cartao_id: foreign.id }, token, true)
        await use(convert, { ...args, mes: at(1) }, token, true)
        await kept()

        const done = await use(convert, args)
        assert.deepEqual(done.removido, {
          id: whole.id,
          tipo: 'compra',
          mes: at(0),
          valor: 60000,
        })
        assert.equal(done.valor_parcela, 10000)
        assert.equal(await spent(0), before[0] + 10000)
        assert.equal(await spent(1), before[1] + 10000)
        const lines = await listed(0)
        assert.ok(!lines.some((row) => row.id === whole.id))
        assert.equal(lines.filter((row) => row.id === done.id).length, 1)
        // Hidden, not deleted; the category came along.
        const [old] =
          await sql`select removed_at from public.invoice_expenses where id=${whole.id}`
        assert.ok(old.removed_at)
        const [plan] =
          await sql`select category_id from public.installment_plans where id=${done.id}`
        assert.equal(plan.category_id, category.id)
        assert.deepEqual(await use(convert, args), done)
        assert.equal(await plans(), count + 1)
      })

      await t.step('Editing a plan changes every month', async () => {
        const done = await use(make, { ...joias, descricao: 'Errado' })
        const args = {
          tipo: 'parcelado',
          id: done.id,
          mes: at(5),
          confirmado: true,
        }
        const change = 'editar_lancamento'
        const before = await spent(2)
        const edited = await use(change, {
          ...args,
          descricao: 'Certo',
          categoria_id: null,
          de_quem: 'pai',
        })
        assert.deepEqual(edited, {
          id: done.id,
          tipo: 'parcelado',
          ok: true,
          numero_parcelas: 10,
          valor_total: 129000,
        })
        assert.equal(await spent(2), before - 12900)
        for (const count of [0, 2]) {
          const line = (await listed(count)).find((row) => row.id === done.id)
          assert.deepEqual(
            [line?.descricao, line?.de_quem, line?.categoria_id],
            ['Certo', 'pai', null],
          )
        }
        const refuse = async (changes: unknown, message: RegExp) =>
          assert.match(
            await use(change, { ...args, ...(changes as object) }, token, true),
            message,
          )
        await refuse({ valor: 100 }, /crie de novo/)
        await refuse({}, /o que editar/)
        await refuse({ descricao: 'x', mes: at(10) }, /tem parcela/)
        await refuse({ descricao: 'x', id: crypto.randomUUID() }, /tem parcela/)
        await refuse({ descricao: 'x', tipo: 'parcela' }, /tipo/)
        await refuse({ categoria_id: crypto.randomUUID() }, /Categoria/)
        await use(change, { ...args, de_quem: 'eu' })
        assert.equal(await spent(2), before)
        // Leaves things as they were.
        await sql`delete from public.installment_plans where id=${done.id}`
      })

      await t.step('Removing a plan hides it everywhere', async () => {
        const erase = 'remover_lancamento'
        const before = [await spent(0), await spent(1), await spent(3)]
        const done = await use(make, { ...joias, descricao: 'Sai' })
        assert.equal(await spent(3), before[2] + 12900)
        const args = {
          tipo: 'parcelado',
          id: done.id,
          mes: at(1),
          confirmacao: 'pode remover',
          chave_idempotencia: 'remover parcelado',
        }
        assert.match(
          await use(erase, { ...args, confirmacao: 'sim' }, token, true),
          /confirmacao/,
        )
        assert.match(await use(erase, args, writer, true), /sem permissão/)
        await sql`update public.installment_plans set external_key='banco' where id=${done.id}`
        assert.match(await use(erase, args, token, true), /ligado ao banco/)
        await sql`update public.installment_plans set external_key=null where id=${done.id}`
        const removed = await use(erase, args)
        assert.equal(removed.valor_total, 129000)
        assert.deepEqual(await use(erase, args), removed)
        assert.deepEqual(
          [await spent(0), await spent(1), await spent(3)],
          before,
        )
        for (const count of [0, 1, 3])
          assert.ok(!(await listed(count)).some((row) => row.id === done.id))
        const bill = await use('fatura_banco', {
          cartao_id: card.id,
          mes: at(0),
        })
        assert.ok(
          !bill.so_no_aerarium.some(
            (row: { id: string }) => row.id === done.id,
          ),
        )
        // Gone for the app too, and still there to bring back.
        const seen = async () => {
          await sql`select set_config('request.jwt.claims',${JSON.stringify({ sub: user, role: 'authenticated' })},true)`
          await sql`set local role authenticated`
          const [row] =
            await sql`select (select count(*)::int from public.installment_plans where id=${done.id}) as plans,
             (select count(*)::int from public.v_installment_schedule where plan_id=${done.id}) as parts`
          await sql`reset role`
          return [row.plans, row.parts]
        }
        assert.deepEqual(await seen(), [0, 0])
        await use(erase, { ...args, chave_idempotencia: 'x' }, token, true)
        await sql`update public.installment_plans set removed_at=null where user_id=${user} and id=${done.id}`
        assert.deepEqual(await seen(), [1, 10])
        assert.equal(await spent(3), before[2] + 12900)
        await use(erase, { ...args, chave_idempotencia: 'de novo' })
        assert.equal(await spent(3), before[2])
      })

      await t.step('Paying the bill pays its installments', async () => {
        const { faturas } = await use('faturas', { mes: at(0) })
        const bill = faturas.find(
          (row: { cartao_id: string }) => row.cartao_id === card.id,
        )
        await use('marcar_como_pago', {
          tipo: 'fatura',
          id: bill.id,
          mes: at(0),
          confirmado: true,
        })
        const line = (await listed(1)).find((row) => row.valor === 12900)
        assert.equal(line?.parcela?.nao_pagas, 9)
        assert.equal(line?.parcela?.valor_nao_pago, 9 * 12900)
        // Paid in part: closed months do not change through the MCP.
        const args = { tipo: 'parcelado', id: line!.id, mes: at(1) }
        assert.match(
          await use(
            'remover_lancamento',
            { ...args, confirmacao: 'pode remover' },
            token,
            true,
          ),
          /parcela paga/,
        )
        const change = { ...args, confirmado: true }
        assert.match(
          await use(
            'editar_lancamento',
            { ...change, de_quem: 'pai' },
            token,
            true,
          ),
          /parcela paga/,
        )
        await use('editar_lancamento', { ...change, descricao: 'Outro nome' })
      })

      await t.step('Tools by permission, and the audit', async () => {
        const names = async (pat: string) =>
          (await send('tools/list', {}, pat)).tools.map(
            (tool: { name: string }) => tool.name,
          )
        assert.ok((await names(writer)).includes(make))
        assert.ok(!(await names(writer)).includes(convert))
        assert.ok((await names(token)).includes(convert))
        assert.ok(!(await names(reader)).includes(make))
        const audit =
          await sql`select operation,outcome,before_state,after_state from private.mcp_audit where user_id=${user}`
        const of = (name: string, outcome: string) =>
          audit.filter(
            (row) => row.operation === name && row.outcome === outcome,
          )
        assert.ok(of(make, 'forbidden').length && of(make, 'replay').length)
        const [row] = of(convert, 'ok')
        assert.equal(Number(row.before_state.amount), 600)
        assert.equal(row.after_state.valor_total, 60000)
        assert.ok(row.after_state.removido.removed_at)
        assert.ok(!JSON.stringify(audit).includes('Sofá'))
      })
      throw rollback
    })
  } catch (e) {
    if (e !== rollback) throw e
  } finally {
    await db.end()
  }
})
