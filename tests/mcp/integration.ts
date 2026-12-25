import assert from 'node:assert/strict'
import postgres from 'npm:postgres@3.4.5'
import { pluggyGateway } from '../../supabase/functions/mcp/bank.ts'
import { server } from '../../supabase/functions/mcp/server.ts'
import {
  hash,
  manage,
  ownerOnly,
} from '../../supabase/functions/_shared/mcpSecurity.ts'

// The bank tools have their own tests (bank.ts).
const noBank = pluggyGateway(() => '')

Deno.test('MCP • local Postgres, real owner RLS, rollback', async (t) => {
  const url = Deno.env.get('MCP_TEST_DB')!
  assert.equal(new URL(url).host, '127.0.0.1:54322')
  const db = postgres(url, { prepare: false, max: 1 })
  const rollback = new Error('rollback')
  try {
    await db.begin(async (sql) => {
      const user = crypto.randomUUID(),
        other = crypto.randomUUID()
      await sql`insert into auth.users(id) values (${user}),(${other})`
      const [month] =
        await sql`insert into public.months(user_id,ref) values(${user},'2026-10-01'),(${other},'2026-10-01') returning id`
      const [card, foreign] =
        await sql`insert into public.cards(user_id,name) values(${user},'Teste'),(${other},'Outro') returning id`
      const [cat, hidden] =
        await sql`insert into public.categories(user_id,name,color) values(${user},'Teste','#abcdef'),(${other},'Outro','#123456') returning id`
      await sql`insert into public.user_settings(user_id,other_person,other_bank_until) values(${user},'Pai','2100-01-01')`
      const issue = async (owner: string, scopes: string[]) => {
        const result = await manage(sql, owner, {
          action: 'create',
          name: 'Teste',
          days: null,
          scopes,
        })
        assert.ok(result.token)
        return result.token
      }
      const token = await issue(user, ['read', 'write', 'delete']),
        reader = await issue(user, ['read']),
        second = await issue(other, ['read', 'write', 'delete'])
      const expired = await issue(user, ['read']),
        revoked = await issue(user, ['read'])
      const selector = (pat: string) => pat.slice(4, 40)
      await sql`update private.mcp_tokens set expires_at=now()-interval '1 day' where user_id=${user} and id=${selector(expired)}`
      await manage(sql, user, { action: 'revoke', id: selector(revoked) })
      await manage(sql, other, { action: 'revoke', id: selector(token) })
      // Every HTTP request gets its own savepoint inside the test transaction.
      // Both accounts are allowed here, to test that they never mix; the
      // owner check has its own step.
      const nested = Object.assign(sql, {
        begin: sql.savepoint,
      }) as unknown as postgres.Sql
      const serve = server(nested, false, () => true, noBank)
      const ip = '192.0.2.22'
      const send = (
        body: unknown,
        pat = token,
        headers: Record<string, string> = {},
      ) =>
        serve(
          new Request('https://localhost/mcp', {
            method: 'POST',
            body: JSON.stringify(body),
            headers: {
              'content-type': 'application/json',
              authorization: 'Bearer ' + pat,
              'cf-connecting-ip': ip,
              ...headers,
            },
          }),
        )
      const rpc = async (method: string, params: unknown = {}, pat = token) => {
        const response = await send(
          { jsonrpc: '2.0', id: 1, method, params },
          pat,
        )
        assert.equal(response.status, 200)
        return response.json()
      }
      const use = async (
        name: string,
        args: unknown = {},
        pat = token,
        fail = false,
      ) => {
        const { result } = await rpc(
          'tools/call',
          { name, arguments: args },
          pat,
        )
        assert.ok(result)
        const text = result.content[0].text
        assert.equal(result.isError, fail, name + ' ' + text)
        if (fail) {
          assert.doesNotMatch(text, /Não consegui concluir/)
          return text
        }
        return JSON.parse(text)
      }
      const mes = '2026-10',
        period = { mes }
      const purchase = {
        mes,
        tipo: 'compra',
        descricao: 'Descrição de teste',
        cartao_id: card.id,
        categoria_id: cat.id,
        valor: 1234,
        de_quem: 'eu',
        confirmado: true,
        chave_idempotencia: 'teste',
      }
      const create = 'criar_lancamento',
        list = 'listar_lancamentos',
        edit = 'editar_lancamento',
        remove = 'remover_lancamento',
        paid = 'marcar_como_pago'
      const balance = () => use('resumo_mensal', period)
      await t.step(
        'Authentication, negotiation, scope filtering and transport',
        async () => {
          for (const bad of [
            'invalid',
            expired,
            revoked,
            token.slice(0, -2) + 'zz',
            token.slice(0, 41) + '0'.repeat(64),
          ]) {
            const response = await send({}, bad)
            assert.equal(response.status, 401)
            assert.deepEqual(await response.json(), {
              error: 'Não autorizado.',
            })
          }
          assert.equal(
            (await send({}, reader, { origin: 'https://invalid.test' })).status,
            403,
          )
          assert.equal(
            (await send({}, reader, { 'x-forwarded-proto': 'http' })).status,
            403,
          )
          assert.equal(
            (await send({}, reader, { 'mcp-protocol-version': 'invalid' }))
              .status,
            400,
          )
          assert.equal(
            (
              await send({
                jsonrpc: '2.0',
                method: 'notifications/initialized',
              })
            ).status,
            202,
          )
          assert.equal(
            (
              await rpc('initialize', {
                protocolVersion: '2025-06-18',
                capabilities: {},
                clientInfo: { name: 'test', version: '1' },
              })
            ).result.protocolVersion,
            '2025-06-18',
          )
          assert.equal((await rpc('other')).error.code, -32601)
          assert.deepEqual((await rpc('ping')).result, {})
          assert.equal(
            (await rpc('tools/list', {}, reader)).result.tools.length,
            6,
          )
          assert.equal((await rpc('tools/list')).result.tools.length, 16)
          assert.equal(
            (await rpc('tools/call', { name: 'constructor' })).error.code,
            -32602,
          )
          await use(create, purchase, reader, true)
          const data = await manage(sql, user, { action: 'list' })
          assert.ok(
            !JSON.stringify(data).includes(hash(token)) &&
              !JSON.stringify(data).includes(token),
          )
        },
      )
      await t.step(
        'Input validation, references and two accounts',
        async () => {
          for (const changes of [
            { valor: -1 },
            { valor: 1.2 },
            { descricao: '   ' },
            { mes: '2026-13' },
            { mes: '2026-09' },
            { cartao_id: foreign.id },
            { categoria_id: hidden.id },
            { user_id: other },
            { confirmado: false },
          ]) {
            await use(create, { ...purchase, ...changes }, token, true)
          }
          const data = await use('cadastros')
          assert.deepEqual(
            data.cartoes.map((c: { id: string }) => c.id),
            [card.id],
          )
          assert.deepEqual(
            data.categorias.map((c: { id: string }) => c.id),
            [cat.id],
          )
          assert.deepEqual(
            (await use('cadastros', {}, second)).cartoes.map(
              (c: { id: string }) => c.id,
            ),
            [foreign.id],
          )
        },
      )
      await t.step('Only the owner of the app gets in', async () => {
        const env = (values: Record<string, string>) => (name: string) =>
          values[name]
        const status = async (
          values: Record<string, string>,
          pat: string,
          local = false,
        ) =>
          (
            await server(
              nested,
              local,
              ownerOnly(env(values), local),
              noBank,
            )(
              new Request('https://localhost/mcp', {
                method: 'POST',
                body: '{"jsonrpc":"2.0","id":1,"method":"ping"}',
                headers: {
                  'content-type': 'application/json',
                  authorization: 'Bearer ' + pat,
                },
              }),
            )
          ).status
        const mine = { MCP_OWNER_USER_ID: user }
        assert.equal(await status(mine, token), 200)
        assert.equal(await status(mine, second), 401)
        // Without its own secret, the Open Finance owner; with it, it wins.
        assert.equal(await status({ PLUGGY_OWNER_USER_ID: user }, token), 200)
        assert.equal(await status({ PLUGGY_OWNER_USER_ID: user }, second), 401)
        assert.equal(
          await status({ ...mine, PLUGGY_OWNER_USER_ID: other }, second),
          401,
        )
        // No secret at all: nobody in the cloud, anyone on this computer.
        assert.equal(await status({}, token), 401)
        assert.equal(await status({}, token, true), 200)
      })
      const own = await use(create, purchase)
      const target = { id: own.id, mes, tipo: 'compra' }
      await t.step(
        'Stable receipt, no duplicate, no cross-account access',
        async () => {
          assert.deepEqual(await use(create, purchase), own)
          await use(create, { ...purchase, valor: 333 }, token, true)
          assert.equal((await use(list)).lancamentos.length, 1)
          assert.equal((await use(list, {}, second)).lancamentos.length, 0)
          await use(
            edit,
            { ...target, valor: 10, confirmado: true },
            second,
            true,
          )
          await use(
            remove,
            { ...target, confirmacao: 'pode remover' },
            second,
            true,
          )
          await use(edit, {
            ...target,
            valor: 1550,
            descricao: 'Alteração',
            confirmado: true,
          })
          assert.equal((await balance()).saidas, 1550)
        },
      )
      const dad = await use(create, {
        ...purchase,
        de_quem: 'pai',
        valor: 500,
        chave_idempotencia: 'pai',
      })
      const invoice = (await use('faturas', period)).faturas[0]
      await t.step(
        'Father, other people, bank remainder and repayments',
        async () => {
          assert.equal(invoice.pai, 500)
          assert.equal(invoice.meu, 1550)
          const [person] =
            await sql`insert into public.people(user_id,name) values(${user},'Pessoa') returning id`
          await sql`insert into public.invoice_expenses(user_id,invoice_id,description,person_id,amount) values (${user},${invoice.id},'Outra',${person.id},2)`
          await sql`update public.invoices set bank_total=30 where user_id=${user} and id=${invoice.id}`
          await sql`insert into public.incomes(user_id,month_id,description,amount,kind,person_id) values(${user},${month.id},'Pessoa',2,'from_other',${person.id})`
          await use(create, {
            tipo: 'repasse',
            mes,
            descricao: 'Pai',
            valor: 400,
            de_quem: 'pai',
            confirmado: true,
          })
          await use(create, {
            tipo: 'entrada',
            mes,
            descricao: 'Entrada',
            valor: 2000,
            de_quem: 'eu',
            confirmado: true,
          })
          assert.deepEqual(await balance(), {
            mes,
            entradas: 2000,
            saidas: 1550,
            disponivel: 450,
            falta_pagar: 1550,
            pai_deve: 850,
          })
          assert.deepEqual((await use('faturas', period)).faturas[0], {
            ...invoice,
            total: 3000,
            outras_pessoas: 200,
            pai: 1250,
            total_banco: 3000,
            origem_total: 'manual',
          })
          assert.equal(
            (
              await use(list, {
                mes,
                de_quem: 'pai',
                cartao_id: card.id,
                categoria_id: cat.id,
              })
            ).lancamentos[0].id,
            dad.id,
          )
          assert.equal((await use(list, { limite: 1 })).proxima_pagina, 2)
        },
      )
      await t.step(
        'Separate delete, recovery, payments without double spend, audit',
        async () => {
          const deletion = { ...target, confirmacao: 'pode remover' }
          await use(remove, deletion, await issue(user, ['write']), true)
          await use(remove, { ...deletion, confirmacao: 'sim' }, token, true)
          await use(remove, deletion)
          assert.equal((await balance()).saidas, 0)
          const [restored] =
            await sql`update public.invoice_expenses set removed_at=null where user_id=${user} and id=${own.id} and removed_at is not null returning id`
          assert.equal(restored.id, own.id)
          const bill = await use(create, {
            mes,
            tipo: 'conta',
            descricao: 'Luz',
            valor: 22,
            de_quem: 'eu',
            confirmado: true,
          })
          await use(
            edit,
            { mes, tipo: 'conta', id: bill.id, confirmado: true },
            token,
            true,
          )
          await use(paid, { mes, tipo: 'conta', id: bill.id, confirmado: true })
          await use(paid, {
            mes,
            tipo: 'fatura',
            id: invoice.id,
            confirmado: true,
          })
          assert.equal((await balance()).saidas, 1572)
          assert.equal((await balance()).falta_pagar, 0)
          await use(remove, deletion, token, true)
          const rows =
            await sql`select * from private.mcp_audit where user_id=${user} and token_id=${selector(token)}`
          assert.ok(
            rows.some(
              (r) =>
                r.operation === edit &&
                r.before_state?.amount === '12.34' &&
                r.after_state?.amount === '15.50',
            ),
          )
          assert.ok(
            !JSON.stringify(rows).includes(token) &&
              !JSON.stringify(rows).includes(purchase.descricao),
          )
        },
      )
      await t.step(
        'Bills and incomes stay recoverable and hidden from app views',
        async () => {
          for (const tipo of ['conta', 'entrada']) {
            const created = await use(create, {
              tipo,
              mes,
              descricao: 'Exemplo',
              valor: 100,
              de_quem: 'eu',
              confirmado: true,
            })
            const target = { tipo, mes, id: created.id }
            const patch = {
              ...target,
              valor: 1,
              confirmado: true,
              chave_idempotencia: 'edit-' + tipo,
            }
            assert.deepEqual(await use(edit, patch), await use(edit, patch))
            const deletion = {
              ...target,
              confirmacao: 'pode remover',
              chave_idempotencia: 'remove-' + tipo,
            }
            assert.deepEqual(
              await use(remove, deletion),
              await use(remove, deletion),
            )
            const table = sql(
              tipo === 'conta' ? 'public.bills' : 'public.incomes',
            )
            const [record] =
              await sql`select removed_at,amount from ${table} where id=${created.id} and user_id=${user}`
            assert.ok(record.removed_at)
            assert.equal(record.amount, '0.01')
            assert.ok(
              !(await use(list)).lancamentos.some(
                (item: { id: string }) => item.id === created.id,
              ),
            )
          }
          const [row] =
            await sql`select incomes,outflows from public.v_month_summary where user_id=${user} and month_id=${month.id}`
          assert.equal(Number(row.incomes), 20)
          assert.equal(Number(row.outflows), 15.72)
          await sql`insert into public.installment_plans(user_id,description,installment_amount,total_installments,first_month,for_other)
        values(${user},'Teste',1.01,2,'2026-10-01',true)`
          assert.equal((await balance()).pai_deve, 951)
        },
      )
      await t.step('The day of a launch, apart from its month', async () => {
        // This step alone is close to the limit of calls in a minute.
        await sql`update private.mcp_limits set hits=0`
        const now = new Date()
        const dayAt = (days: number) =>
          new Date(now.getTime() + days * 86_400_000).toLocaleDateString(
            'en-CA',
            { timeZone: 'America/Sao_Paulo' },
          )
        const today = dayAt(0),
          past = dayAt(-22),
          older = dayAt(-40)
        // A month still open: the one above is paid.
        const open = '2026-11'
        await sql`insert into public.months(user_id,ref) values(${user},'2026-11-01')`
        const base = {
          ...purchase,
          mes: open,
          chave_idempotencia: undefined,
        }
        const find = async (id: string) =>
          (await use(list, { mes: open })).lancamentos.find(
            (item: { id: string }) => item.id === id,
          )
        const stored = async (id: string) =>
          (
            await sql`select spent_on::text as day,occurred_at as at,invoice_id,amount,description,category_id,for_other
 from public.invoice_expenses where id=${id}`
          )[0]

        // Without a date, as before: today, with the time.
        const plain = await use(create, base)
        assert.equal((await find(plain.id)).data, today)
        assert.ok((await stored(plain.id)).at)
        const same = await use(create, { ...base, data: today })
        assert.ok((await stored(same.id)).at)

        // A past day: only the day, in the month and invoice asked for.
        const dated = {
          ...base,
          data: past,
          chave_idempotencia: 'data-passada',
        }
        const made = await use(create, dated)
        assert.deepEqual(await use(create, dated), made)
        await use(create, { ...dated, data: older }, token, true)
        const row = await find(made.id)
        assert.equal(row.data, past)
        assert.equal(row.mes, open)
        const before = await stored(made.id)
        assert.equal(before.at, null)
        assert.equal(before.invoice_id, (await stored(plain.id)).invoice_id)
        const total = await use('resumo_mensal', { mes: open })

        // Changing the day changes nothing else.
        const change = {
          id: plain.id,
          tipo: 'compra',
          mes: open,
          data: older,
          confirmado: true,
        }
        const original = await stored(plain.id)
        await use(edit, change)
        assert.deepEqual(await stored(plain.id), {
          ...original,
          day: older,
          at: null,
        })
        assert.deepEqual(await use('resumo_mensal', { mes: open }), total)
        // The same day keeps the time; another field keeps the day.
        const timed = await stored(same.id)
        await use(edit, { ...change, id: same.id, data: today })
        assert.deepEqual(await stored(same.id), timed)
        await use(edit, { ...change, data: undefined, valor: 1000 })
        assert.equal((await stored(plain.id)).day, older)
        // Newest day first.
        assert.deepEqual(
          (await use(list, { mes: open, cartao_id: card.id })).lancamentos.map(
            (item: { id: string }) => item.id,
          ),
          [same.id, made.id, plain.id],
        )

        // A bill has a day too; an income only its month.
        const bill = await use(create, {
          ...base,
          tipo: 'conta',
          cartao_id: undefined,
          data: past,
        })
        assert.equal((await find(bill.id)).data, past)
        await use(edit, { ...change, id: bill.id, tipo: 'conta' })
        assert.equal((await find(bill.id)).data, older)
        const income = {
          mes: open,
          tipo: 'entrada',
          descricao: 'Entrada',
          valor: 100,
          de_quem: 'eu',
          confirmado: true,
        }
        assert.match(
          await use(create, { ...income, data: past }, token, true),
          /têm data/,
        )
        assert.equal((await find((await use(create, income)).id)).data, null)

        for (const [data, message] of [
          ['03/12/2026', /AAAA-MM-DD/],
          ['2026-02-30', /não existe/],
          [dayAt(-800), /fora do intervalo/],
          [dayAt(40), /fora do intervalo/],
        ] as const) {
          assert.match(
            await use(create, { ...base, data }, token, true),
            message,
          )
          assert.match(
            await use(edit, { ...change, data }, token, true),
            message,
          )
        }
        assert.equal((await stored(plain.id)).day, older)

        // A purchase from the bank keeps the bank's day.
        await sql`update public.invoice_expenses set external_id='tx-data' where id=${made.id}`
        assert.match(
          await use(edit, { ...change, id: made.id }, token, true),
          /veio do banco/,
        )

        const [audited] =
          await sql`select fields,before_state,after_state from private.mcp_audit
 where user_id=${user} and operation=${edit} and after_state->>'id'=${bill.id}`
        assert.ok(audited.fields.includes('data'))
        assert.notEqual(
          audited.before_state.occurred_at,
          audited.after_state.occurred_at,
        )
      })
      await t.step('A card’s name and days', async () => {
        await sql`update private.mcp_limits set hits=0`
        const name = 'editar_cartao'
        const args = { cartao_id: card.id, confirmado: true }
        const saved = async () =>
          (await use('cadastros')).cartoes.find(
            (item: { id: string }) => item.id === card.id,
          )
        // Everything but the card itself.
        const rest = async () =>
          JSON.stringify([
            await sql`select * from public.invoices where user_id=${user} order by id`,
            await sql`select * from public.invoice_expenses where user_id=${user} order by id`,
            await sql`select * from public.subscriptions where user_id=${user} order by id`,
            await sql`select * from public.bank_accounts where user_id=${user} order by id`,
            await sql`select * from public.cards where user_id<>${user} or id<>${card.id} order by id`,
          ])
        await sql`update public.cards set closing_day=25,due_day=3 where id=${card.id}`
        await sql`insert into public.subscriptions(user_id,card_id,name,amount,charge_day,started_on,first_month)
 values(${user},${card.id},'Assinatura',10,25,'2026-10-25','2026-11-01')`
        const before = await rest()

        for (const [extra, message] of [
          [{}, /Informe o que editar/],
          [{ dia_fechamento: 0 }, /dia_fechamento: use um dia de 1 a 31/],
          [{ dia_vencimento: 32 }, /dia_vencimento: use um dia de 1 a 31/],
          [{ dia_vencimento: 1.5 }, /de 1 a 31/],
          [{ nome: '  ' }, /nome/],
          [{ nome: 'x'.repeat(61) }, /nome/],
          [{ dia_vencimento: 4, confirmado: false }, /confirmado/],
          [{ dia_vencimento: 4, cartao_id: foreign.id }, /não encontrado/],
        ] as const)
          assert.match(
            await use(name, { ...args, ...extra }, token, true),
            message,
          )
        await use(name, { ...args, dia_vencimento: 4 }, reader, true)
        const start = await saved()
        assert.deepEqual([start.fechamento, start.vencimento], [25, 3])

        const change = {
          ...args,
          dia_fechamento: 26,
          dia_vencimento: 4,
          chave_idempotencia: 'cartao',
        }
        const done = await use(name, change)
        assert.deepEqual(done.antes, {
          nome: start.nome,
          fechamento: 25,
          vencimento: 3,
        })
        assert.deepEqual(done.depois, {
          nome: start.nome,
          fechamento: 26,
          vencimento: 4,
        })
        assert.match(done.avisos.join(' '), /assinaturas/)
        // One field leaves the others, and a repeated call changes nothing.
        await use(name, { ...args, dia_vencimento: 5 })
        assert.deepEqual(await use(name, change), done)
        assert.deepEqual(await saved(), {
          ...start,
          fechamento: 26,
          vencimento: 5,
        })
        await use(name, { ...args, nome: ' Novo nome ' })
        assert.deepEqual(await saved(), {
          ...start,
          nome: 'Novo nome',
          fechamento: 26,
          vencimento: 5,
        })
        assert.match(
          (await use(name, { ...args, dia_vencimento: 5 })).avisos.join(' '),
          /já estava assim/,
        )
        // Due after it closes: the invoice of a purchase moves, and it is told.
        await sql`update public.user_settings set due_next_month=true where user_id=${user}`
        await sql`update public.cards set auto_debit=true where id=${card.id}`
        const flipped = (
          await use(name, { ...args, dia_vencimento: 28 })
        ).avisos.join(' ')
        assert.match(flipped, /uma compra de hoje cai na fatura/)
        assert.match(flipped, /débito automático/)
        assert.equal(await rest(), before)

        const history =
          await sql`select token_id,at,before_state,after_state from private.mcp_audit
 where user_id=${user} and operation=${name} and outcome='ok' order by id`
        assert.equal(history.length, 5)
        assert.equal(history[0].token_id, selector(token))
        assert.deepEqual(
          [history[0].before_state, history[0].after_state].map((state) => [
            state.closing_day,
            state.due_day,
          ]),
          [
            [25, 3],
            [26, 4],
          ],
        )
        assert.ok(!JSON.stringify(history).includes('Novo nome'))
      })
      await t.step('Shared IP and token limits', async () => {
        await sql`update private.mcp_limits set hits=60,minute=now()+interval '1 minute' where bucket=${hash('token:' + selector(token))}`
        assert.equal((await send({})).status, 429)
        assert.deepEqual((await rpc('ping', {}, reader)).result, {})
        await sql`update private.mcp_limits set hits=120,minute=now()+interval '1 minute' where bucket=${hash('ip:' + ip)}`
        assert.equal((await send({}, reader)).status, 429)
      })
      throw rollback
    })
  } catch (e) {
    if (e !== rollback) throw e
  } finally {
    await db.end()
  }
})
