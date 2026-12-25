import assert from 'node:assert/strict'
import postgres from 'npm:postgres@3.4.5'
import { pluggyGateway } from '../../supabase/functions/mcp/bank.ts'
import { server } from '../../supabase/functions/mcp/server.ts'
import { manage } from '../../supabase/functions/_shared/mcpSecurity.ts'

// Creating months against the local Postgres (rolled back).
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

Deno.test('MCP • creating months, rollback', async (t) => {
  const url = Deno.env.get('MCP_TEST_DB')!
  assert.equal(new URL(url).host, '127.0.0.1:54322')
  const db = postgres(url, { prepare: false, max: 1 })
  const rollback = new Error('rollback')
  try {
    await db.begin(async (sql) => {
      const user = crypto.randomUUID(),
        other = crypto.randomUUID()
      await sql`insert into auth.users(id) values (${user}),(${other})`
      const [first] =
        await sql`insert into public.months(user_id,ref) values(${user},${at(0) + '-01'}),(${other},${at(0) + '-01'}) returning id`
      const [card, second, foreign] =
        await sql`insert into public.cards(user_id,name,sort_order) values(${user},'Alfa',0),(${user},'Beta',1),(${other},'Outro',0) returning id`
      await sql`insert into public.incomes(user_id,month_id,description,amount,kind,sort_order)
       values(${user},${first.id},'Salário',5000,'normal',0)`
      await sql`insert into public.bills(user_id,month_id,description,amount,paid,paid_on,sort_order,auto_debit_day,paid_from)
       values(${user},${first.id},'Curso 2/12',100,true,${at(0) + '-01'},0,null,null),
        (${user},${first.id},'Luz',200,false,null,1,10,'santander')`
      await sql`insert into public.invoices(user_id,month_id,card_id,other_amount) values(${user},${first.id},${card.id},300)`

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
      const token = await issue(user, ['read', 'write']),
        reader = await issue(user, ['read'])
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
      const make = 'criar_mes',
        launch = 'criar_lancamento'
      const months = async (owner = user) =>
        (
          await sql`select to_char(ref,'YYYY-MM') as ref from public.months where user_id=${owner} order by ref`
        ).map((row) => row.ref)
      const purchase = (mes: string, extra = {}) => ({
        tipo: 'compra',
        descricao: 'Parcela',
        valor: 1500,
        cartao_id: card.id,
        de_quem: 'eu',
        mes,
        confirmado: true,
        ...extra,
      })

      await t.step('The next month, as the app makes it', async () => {
        const before = await use('resumo_mensal', { mes: at(0) })
        const done = await use(make, { mes: at(1), confirmado: true })
        assert.deepEqual(done, {
          mes: at(1),
          situacao: 'criado_agora',
          meses_criados: [at(1)],
          copiado_de: at(0),
        })
        assert.deepEqual((await use('cadastros')).meses, [at(1), at(0)])
        const [{ id }] =
          await sql`select id from public.months where user_id=${user} and ref=${at(1) + '-01'}`
        const bills =
          await sql`select description,amount::float,paid,auto_debit_day as day,paid_from from public.bills where month_id=${id} order by sort_order`
        assert.deepEqual(
          bills.map((row) => ({ ...row })),
          [
            {
              description: 'Curso 3/12',
              amount: 100,
              paid: false,
              day: null,
              paid_from: null,
            },
            {
              description: 'Luz',
              amount: 200,
              paid: false,
              day: 10,
              paid_from: 'santander',
            },
          ],
        )
        const incomes =
          await sql`select kind,(amount*100)::int as cents from public.incomes where month_id=${id} order by sort_order`
        assert.deepEqual(
          incomes.map((row) => [row.kind, row.cents]),
          [
            ['normal', 500000],
            ['carryover', before.disponivel],
          ],
        )
        const invoices =
          await sql`select card_id,estimated,paid,other_amount::float from public.invoices where month_id=${id}`
        assert.equal(invoices.length, 2)
        assert.deepEqual(
          new Set(invoices.map((row) => row.card_id)),
          new Set([card.id, second.id]),
        )
        assert.ok(
          invoices.every(
            (row) => row.estimated && !row.paid && row.other_amount === 0,
          ),
        )
        const summary = await use('resumo_mensal', { mes: at(1) })
        assert.equal(summary.entradas, 500000 + before.disponivel)
        assert.equal(summary.saidas, 30000)
      })

      await t.step('Again: nothing changes', async () => {
        const count = async () =>
          await sql`select (select count(*) from public.months where user_id=${user})::int as months,
           (select count(*) from public.bills where user_id=${user})::int as bills,
           (select count(*) from public.incomes where user_id=${user})::int as incomes,
           (select count(*) from public.invoices where user_id=${user})::int as invoices`
        const before = await count()
        const done = await use(make, { mes: at(1), confirmado: true })
        assert.deepEqual(done, {
          mes: at(1),
          situacao: 'ja_existia',
          meses_criados: [],
          copiado_de: null,
        })
        assert.deepEqual({ ...(await count())[0] }, { ...before[0] })
      })

      await t.step('What is refused creates nothing', async () => {
        const before = await months()
        for (const mes of [at(25), at(-13), '2099-01', '1999-01'])
          assert.match(
            await use(make, { mes, confirmado: true }, token, true),
            /fora da janela/,
          )
        for (const mes of ['2027-13', '2027-1', '2027-02-01', 'fevereiro', ''])
          assert.match(
            await use(make, { mes, confirmado: true }, token, true),
            /mes/,
          )
        await use(make, { mes: at(2) }, token, true)
        await use(make, { mes: at(2), confirmado: false }, token, true)
        assert.match(
          await use(make, { mes: at(2), confirmado: true }, reader, true),
          /sem permissão/,
        )
        await use(
          launch,
          purchase(at(2), { criar_mes_se_nao_existir: true }),
          reader,
          true,
        )
        // Without the parameter, as before.
        assert.match(
          await use(launch, purchase(at(2)), token, true),
          /Mês não cadastrado/,
        )
        assert.match(
          await use(
            launch,
            purchase(at(25), { criar_mes_se_nao_existir: true }),
            token,
            true,
          ),
          /fora da janela/,
        )
        // The month and the launch are one thing: a wrong card leaves neither.
        assert.match(
          await use(
            launch,
            purchase(at(3), {
              criar_mes_se_nao_existir: true,
              cartao_id: foreign.id,
            }),
            token,
            true,
          ),
          /Cartão não encontrado/,
        )
        assert.deepEqual(await months(), before)
      })

      await t.step('Launching ahead makes the months between', async () => {
        const args = purchase(at(3), {
          criar_mes_se_nao_existir: true,
          chave_idempotencia: 'adiante',
        })
        const done = await use(launch, args)
        assert.deepEqual(done.meses_criados, [at(2), at(3)])
        assert.deepEqual(await use(launch, args), done)
        assert.deepEqual(await months(), [at(0), at(1), at(2), at(3)])
        assert.ok((await use('cadastros')).meses.includes(at(3)))
        const list = await use('listar_lancamentos', {
          mes: at(3),
          cartao_id: card.id,
        })
        assert.deepEqual(
          list.lancamentos.map((row: { id: string; valor: number }) => [
            row.id,
            row.valor,
          ]),
          [[done.id, 1500]],
        )
        const summary = await use('resumo_mensal', { mes: at(3) })
        assert.equal(summary.saidas, 30000 + 1500)
        const [curso] =
          await sql`select b.description from public.bills b join public.months m on m.id=b.month_id
           where b.user_id=${user} and m.ref=${at(3) + '-01'} and b.description like 'Curso%'`
        assert.equal(curso.description, 'Curso 5/12')
        // Into a month that is there, the parameter does nothing.
        assert.deepEqual(
          (
            await use(
              launch,
              purchase(at(3), { criar_mes_se_nao_existir: true }),
            )
          ).meses_criados,
          [],
        )
      })

      await t.step(
        'An old month, with and without the one before',
        async () => {
          const alone = await use(make, { mes: at(-2), confirmado: true })
          assert.deepEqual(alone.meses_criados, [at(-2)])
          assert.equal(alone.copiado_de, null)
          assert.equal(
            (await use('resumo_mensal', { mes: at(-2) })).entradas,
            0,
          )
          await sql`insert into public.bills(user_id,month_id,description,amount,sort_order)
         select ${user},id,'Aluguel',700,0 from public.months where user_id=${user} and ref=${at(-2) + '-01'}`
          const after = await use(make, { mes: at(-1), confirmado: true })
          assert.equal(after.copiado_de, at(-2))
          assert.equal(
            (await use('resumo_mensal', { mes: at(-1) })).saidas,
            70000,
          )
        },
      )

      await t.step('Only this account, and in the audit', async () => {
        assert.deepEqual(await months(other), [at(0)])
        const audit =
          await sql`select operation,outcome,after_state from private.mcp_audit where user_id=${user} order by id`
        const find = (outcome: string) =>
          audit.filter(
            (row) => row.operation === make && row.outcome === outcome,
          )
        assert.deepEqual(find('ok')[0].after_state, {
          mes: at(1),
          meses_criados: [at(1)],
        })
        assert.ok(find('forbidden').length && find('invalid').length)
        assert.ok(
          audit.some(
            (row) =>
              row.operation === launch &&
              row.after_state?.meses_criados?.length === 2,
          ),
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
