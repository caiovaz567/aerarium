import assert from 'node:assert/strict'
import postgres from 'npm:postgres@3.4.5'
import { pluggyGateway } from '../../supabase/functions/mcp/bank.ts'
import { server } from '../../supabase/functions/mcp/server.ts'
import { manage } from '../../supabase/functions/_shared/mcpSecurity.ts'

// Subscriptions against the local Postgres (rolled back).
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

Deno.test('MCP • subscriptions, rollback', async (t) => {
  const url = Deno.env.get('MCP_TEST_DB')!
  assert.equal(new URL(url).host, '127.0.0.1:54322')
  const db = postgres(url, { prepare: false, max: 1 })
  const rollback = new Error('rollback')
  try {
    await db.begin(async (sql) => {
      const user = crypto.randomUUID(),
        other = crypto.randomUUID()
      await sql`insert into auth.users(id) values (${user}),(${other})`
      const [current] =
        await sql`insert into public.months(user_id,ref) values(${user},${at(0) + '-01'}) returning id`
      const [card, plain, foreign] =
        await sql`insert into public.cards(user_id,name,closing_day,due_day,sort_order)
 values(${user},'Azul',25,4,0),(${user},'Beta',null,null,1),(${other},'Outro',null,null,0) returning id`
      const [category] =
        await sql`insert into public.categories(user_id,name,color) values(${user},'Assinaturas','#abcdef') returning id`
      await sql`insert into public.user_settings(user_id,other_person,other_bank_until,due_next_month)
 values(${user},'Pai','2100-01-01',true)`

      const serve = server(
        Object.assign(sql, { begin: sql.savepoint }) as unknown as postgres.Sql,
        false,
        () => true,
        pluggyGateway(() => ''),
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
        writer = await issue(user, ['read', 'write']),
        stranger = await issue(other, ['read', 'write', 'delete'])
      const use = async (
        name: string,
        args: unknown = {},
        pat = token,
        fail = false,
      ) => {
        await sql`delete from private.mcp_limits`
        const response = await serve(
          new Request('https://localhost/mcp', {
            method: 'POST',
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: 1,
              method: 'tools/call',
              params: { name, arguments: args },
            }),
            headers: {
              'content-type': 'application/json',
              authorization: 'Bearer ' + pat,
            },
          }),
        )
        const { result } = await response.json()
        const text = result.content[0].text
        assert.equal(result.isError, fail, name + ' ' + text)
        if (fail) assert.doesNotMatch(text, /Não consegui concluir/)
        return fail ? text : JSON.parse(text)
      }
      const make = 'criar_assinatura',
        list = 'listar_assinaturas',
        end = 'remover_assinatura'
      // The real case: charged on the closing day, so the next month's.
      const fee = {
        descricao: 'Mensalidade cartão',
        valor: 6650,
        cartao_id: card.id,
        de_quem: 'eu',
        categoria_id: category.id,
        mes_inicio: at(1),
        confirmado: true,
      }
      const invoice = async (mes: string, cartao = card.id) =>
        (await use('faturas', { mes })).faturas.find(
          (item: { cartao_id: string }) => item.cartao_id === cartao,
        )
      const saved = async () =>
        await sql`select id,name,amount::float as amount,charge_day,active,card_id,category_id,note,
 to_char(started_on,'YYYY-MM-DD') as started_on,to_char(first_month,'YYYY-MM') as first_month
 from public.subscriptions where user_id=${user} order by created_at,name`
      let id = ''

      await t.step('What is refused saves nothing', async () => {
        for (const [extra, message] of [
          [{ valor: 0 }, /valor/],
          [{ valor: 66.5 }, /valor/],
          [{ mes_inicio: '01/2027' }, /mes_inicio/],
          [{ mes_inicio: at(30) }, /janela/],
          [{ dia_cobranca: 32 }, /dia_cobranca: use um dia de 1 a 31/],
          [{ descricao: ' ' }, /descricao/],
          [{ descricao: 'x'.repeat(121) }, /descricao/],
          [{ cartao_id: foreign.id }, /Cartão não encontrado/],
          [{ categoria_id: card.id }, /Categoria não encontrada/],
          [{ de_quem: 'pai' }, /de_quem/],
          [{ confirmado: false }, /confirmado/],
        ] as const)
          assert.match(
            await use(make, { ...fee, ...extra }, token, true),
            message,
          )
        await use(make, fee, reader, true)
        await use(
          end,
          { id: card.id, confirmacao: 'pode remover' },
          writer,
          true,
        )
        assert.equal((await saved()).length, 0)
      })

      await t.step('A fee charged on the closing day', async () => {
        const args = { ...fee, chave_idempotencia: 'mensalidade' }
        const done = await use(make, args)
        id = done.id
        assert.equal(done.ja_existia, false)
        assert.equal(done.cartao, 'Azul')
        assert.equal(done.valor, 6650)
        assert.equal(done.dia_cobranca, 25)
        assert.equal(done.mes_inicio, at(1))
        assert.equal(done.primeira_fatura, at(1))
        assert.match(done.avisos.join(' '), /ainda não existe/)
        assert.deepEqual(await use(make, args), done)
        // As the app's form saves it.
        assert.deepEqual(
          [...(await saved())],
          [
            {
              id,
              name: 'Mensalidade cartão',
              amount: 66.5,
              charge_day: 25,
              active: true,
              card_id: card.id,
              category_id: category.id,
              note: null,
              started_on: at(0) + '-25',
              first_month: at(1),
            },
          ],
        )
        const again = await use(make, {
          ...fee,
          descricao: ' MENSALIDADE cartao',
        })
        assert.equal(again.ja_existia, true)
        assert.equal(again.id, id)
        assert.equal((await saved()).length, 1)
      })

      await t.step('It counts from its month on, and only there', async () => {
        await use('criar_mes', { mes: at(2), confirmado: true })
        assert.equal((await invoice(at(0)))?.total ?? 0, 0)
        for (const mes of [at(1), at(2)]) {
          const { total, meu, pai } = await invoice(mes)
          assert.deepEqual([total, meu, pai], [6650, 6650, 0])
          assert.equal((await use('resumo_mensal', { mes })).saidas, 6650)
          assert.deepEqual(
            (await use('listar_lancamentos', { mes })).lancamentos.filter(
              (item: { tipo: string }) => item.tipo !== 'sobra',
            ),
            [],
          )
        }
        // The bank's total has it: nothing of it goes to the father.
        await sql`update public.invoices i set bank_total=66.50 from public.months m
 where m.id=i.month_id and i.card_id=${card.id} and m.ref=${at(1) + '-01'}`
        const { meu, pai } = await invoice(at(1))
        assert.deepEqual([meu, pai], [6650, 0])
      })

      await t.step('The day, a card with no closing, and no card', async () => {
        const later = await use(make, {
          ...fee,
          descricao: 'Outra',
          dia_cobranca: 10,
          mes_inicio: at(2),
        })
        assert.match(later.avisos.join(' '), /mesmo valor.*Mensalidade/)
        const loose = await use(make, {
          ...fee,
          descricao: 'Avulsa',
          cartao_id: undefined,
          categoria_id: undefined,
          dia_cobranca: 31,
        })
        assert.equal(loose.primeira_fatura, null)
        assert.match(loose.avisos.join(' '), /Sem cartão/)
        // No invoice yet in this month: opened, so that it counts.
        const now = await use(make, {
          ...fee,
          descricao: 'Beta',
          cartao_id: plain.id,
          mes_inicio: at(0),
        })
        assert.equal(now.primeira_fatura, at(0))
        assert.equal(now.dia_cobranca, 1)
        assert.equal((await invoice(at(0), plain.id)).total, 6650)
        const rows = new Map((await saved()).map((row) => [row.name, row]))
        assert.equal(rows.get('Outra')!.started_on, at(2) + '-10')
        assert.equal(rows.get('Avulsa')!.started_on.slice(0, 7), at(1))
        assert.equal(rows.get('Beta')!.started_on, at(0) + '-01')
        for (const row of rows.values()) assert.ok(row.first_month)
      })

      await t.step('Listed by account and by card', async () => {
        const all = (await use(list, {}, reader)).assinaturas
        assert.equal(all.length, 4)
        const mine = (await use(list, { cartao_id: card.id })).assinaturas
        assert.deepEqual(
          mine.map((item: { descricao: string }) => item.descricao),
          ['Outra', 'Mensalidade cartão'],
        )
        assert.deepEqual(mine[1], {
          id,
          descricao: 'Mensalidade cartão',
          valor: 6650,
          cartao_id: card.id,
          cartao: 'Azul',
          de_quem: 'eu',
          categoria_id: category.id,
          dia_cobranca: 25,
          mes_inicio: at(1),
        })
        assert.deepEqual((await use(list, {}, stranger)).assinaturas, [])
      })

      await t.step(
        'Removed without changing a month that counted',
        async () => {
          const gone = { confirmacao: 'pode remover' }
          const beta = (await use(list, { cartao_id: plain.id })).assinaturas[0]
            .id
          assert.match(
            await use(end, { ...gone, id: beta }, token, true),
            new RegExp(`fatura aberta: ${at(0)}\\.`),
          )
          await use(end, { id, confirmacao: 'sim' }, token, true)
          await use(end, { ...gone, id }, stranger, true)
          // Paid: the total stays, and it can go.
          await sql`update public.invoices set paid=true where card_id=${plain.id} and month_id=${current.id}`
          await use(end, { ...gone, id: beta })
          assert.equal((await invoice(at(0), plain.id)).total, 6650)
          assert.equal((await invoice(at(1), plain.id)).total, 0)
          // Not started: it just goes.
          await use(end, { ...gone, id })
          assert.equal((await invoice(at(1))).meu, 0)
          await use(end, { ...gone, id }, token, true)
          assert.equal((await saved()).length, 4)
          // A paid invoice is told, and the first one it counts in is after it.
          const back = await use(make, {
            ...fee,
            cartao_id: plain.id,
            mes_inicio: at(0),
          })
          assert.equal(back.primeira_fatura, at(1))
          assert.match(back.avisos.join(' '), /já paga não muda/)
        },
      )

      await t.step('In the audit, without the name', async () => {
        const rows =
          await sql`select operation,before_state,after_state,receipt from private.mcp_audit
 where user_id=${user} and outcome='ok' and operation in (${make},${end}) order by id`
        assert.equal(rows[0].after_state.first_month, at(1))
        assert.equal(rows[0].after_state.amount, 66.5)
        const removed = rows.filter((row) => row.operation === end)
        assert.equal(removed.length, 2)
        assert.equal(removed[0].before_state.active, true)
        assert.equal(removed[0].after_state.active, false)
        assert.ok(
          !JSON.stringify(
            rows.map((row) => [row.before_state, row.after_state]),
          ).includes('Mensalidade'),
        )
      })
      throw rollback
    })
  } catch (e) {
    if (e !== rollback) throw e
  } finally {
    await db.end()
  }
})
