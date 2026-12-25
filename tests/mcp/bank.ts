import assert from 'node:assert/strict'
import postgres from 'npm:postgres@3.4.5'
import { pluggyGateway } from '../../supabase/functions/mcp/bank.ts'
import { server } from '../../supabase/functions/mcp/server.ts'
import { manage } from '../../supabase/functions/_shared/mcpSecurity.ts'

// The bank tools against the local Postgres (rolled back) and a Pluggy that
// only exists here.
const SECRET = 'segredo-da-pluggy'
const CPF = '123.456.789-09'
const day = (offset: number) =>
  new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)
const closedDue = day(-10),
  openDue = day(25)
const closedMonth = closedDue.slice(0, 7),
  openMonth = openDue.slice(0, 7)

type Fake = {
  status: string
  broken?: boolean
  transactions: Record<string, unknown>[]
  total: number
}
const purchase = (
  id: string,
  amount: number,
  offset: number,
  extra: Record<string, unknown> = {},
) => ({
  id,
  description: id,
  amount,
  date: `${day(offset)}T15:00:00.000Z`,
  status: 'POSTED',
  ...extra,
})
const inBill = (item: string) => ({
  creditCardMetadata: { billId: `bill-${item}` },
})

function fakePluggy(banks: Record<string, Fake>) {
  const calls: string[] = []
  const ask = (input: string | URL | Request, options?: RequestInit) => {
    const url = new URL(String(input))
    const method = options?.method ?? 'GET'
    calls.push(`${method} ${url.pathname}`)
    const json = (body: unknown, status = 200) =>
      Promise.resolve(Response.json(body, { status }))
    if (url.pathname === '/auth') return json({ apiKey: SECRET })
    const id =
      /^\/items\/(.+)$/.exec(url.pathname)?.[1] ??
      url.searchParams.get('itemId') ??
      url.searchParams.get('accountId')!.slice(4)
    const bank = banks[id]
    if (!bank || bank.broken) return json({ message: SECRET }, 500)
    if (url.pathname.startsWith('/items/')) {
      return json({
        id,
        status: bank.status,
        lastUpdatedAt: new Date().toISOString(),
        clientUserId: SECRET,
      })
    }
    if (url.pathname === '/accounts')
      return json({
        results: [
          { id: 'cc-' + id, type: 'BANK', name: 'Conta', taxNumber: CPF },
          {
            id: 'acc-' + id,
            type: 'CREDIT',
            name: `Cartão ${id} ${CPF}`,
            number: '5162 9999 8888 5580',
            owner: 'Nome Completo',
            taxNumber: CPF,
            creditData: {
              balanceCloseDate: day(18),
              balanceDueDate: openDue,
              creditLimit: 5000,
              availableCreditLimit: 1234.56,
            },
          },
        ],
      })
    if (url.pathname === '/bills')
      return json({
        results: [
          { id: 'bill-' + id, dueDate: closedDue, totalAmount: bank.total },
        ],
      })
    return json({ results: bank.transactions, next: null })
  }
  return { ask: ask as typeof fetch, calls }
}

Deno.test('MCP • bank tools with a fictitious Pluggy, rollback', async (t) => {
  const url = Deno.env.get('MCP_TEST_DB')!
  assert.equal(new URL(url).host, '127.0.0.1:54322')
  const db = postgres(url, { prepare: false, max: 1 })
  const rollback = new Error('rollback')
  try {
    await db.begin(async (sql) => {
      const user = crypto.randomUUID(),
        other = crypto.randomUUID()
      await sql`insert into auth.users(id) values (${user}),(${other})`
      const months =
        await sql`insert into public.months(user_id,ref) values(${user},${closedMonth + '-01'}),(${user},${openMonth + '-01'}) returning id`
      const cards =
        await sql`insert into public.cards(user_id,name) values(${user},'Alfa'),(${user},'Beta'),(${user},'Gama'),(${user},'Sem banco') returning id`
      const [alfa, beta, gama, loose] = cards.map((row) => row.id as string)
      await sql`insert into public.user_settings(user_id,other_person,other_bank_until,bank_purchases) values(${user},'Pai','2100-01-01',true)`
      for (const [item, card] of [
        ['alfa', alfa],
        ['beta', beta],
        ['gama', gama],
      ])
        await sql`insert into public.bank_accounts(user_id,pluggy_account_id,item_id,name,number,card_id)
         values(${user},${'acc-' + item},${item},${'Cartão ' + CPF},'5580',${card})`
      // As after a first import made in the app, long ago.
      await sql`insert into public.bank_records(user_id,external_id,kind) values(${user},${'start:' + day(-60)},'ignored')`
      const [invoice] =
        await sql`insert into public.invoices(user_id,month_id,card_id) values(${user},${months[0].id},${alfa}) returning id`
      await sql`insert into public.invoice_expenses(user_id,invoice_id,description,amount,spent_on)
       values(${user},${invoice.id},'Mercado do mês',80,${day(-20)}),(${user},${invoice.id},'Só no app',15,${day(-20)})`

      const banks: Record<string, Fake> = {
        alfa: {
          status: 'UPDATED',
          total: 300,
          transactions: [
            purchase('MERCADO', 80, -21, inBill('alfa')),
            purchase(`PIX ${CPF}`, 120, -19, inBill('alfa')),
            purchase('PAGAMENTO RECEBIDO', -500, -18, inBill('alfa')),
            purchase('CURSO 01/03', 50, -17, {
              creditCardMetadata: {
                billId: 'bill-alfa',
                installmentNumber: 1,
                totalInstallments: 3,
              },
            }),
            purchase('PADARIA', 9.9, -1, { status: 'PENDING' }),
            // Bought a long time ago: never imported by looking at a bill.
            purchase('ANTIGA', 11, -200),
          ],
        },
        beta: { status: 'LOGIN_ERROR', total: 0, transactions: [] },
        gama: { status: 'UPDATED', total: 0, transactions: [], broken: true },
      }
      const { ask, calls } = fakePluggy(banks)
      const nested = Object.assign(sql, {
        begin: sql.savepoint,
      }) as unknown as postgres.Sql
      const env: Record<string, string> = {
        PLUGGY_CLIENT_ID: 'id',
        PLUGGY_CLIENT_SECRET: SECRET,
        PLUGGY_ITEM_IDS: 'alfa, beta, gama',
      }
      const serve = server(
        nested,
        false,
        () => true,
        pluggyGateway(
          (name) => env[name] ?? '',
          ask,
          () => Promise.resolve(),
        ),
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
        reader = await issue(user, ['read']),
        foreign = await issue(other, ['read', 'write'])
      const raw = async (name: string, args: unknown, pat: string) => {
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
        const text = await response.text()
        for (const secret of [
          SECRET,
          CPF,
          '5580',
          'Nome Completo',
          'acc-',
          'bill-',
        ])
          assert.ok(!text.includes(secret), `${name} leaked ${secret}`)
        return JSON.parse(text).result
      }
      const use = async (
        name: string,
        args: unknown = {},
        pat = token,
        fail = false,
      ) => {
        // The limit on bank calls has its own step.
        await sql`delete from private.mcp_limits`
        const result = await raw(name, args, pat)
        const text = result.content[0].text
        assert.equal(result.isError, fail, name + ' ' + text)
        return fail ? text : JSON.parse(text)
      }
      const expenses = async () =>
        await sql`select description,note,amount,external_id is not null as bank from public.invoice_expenses where user_id=${user} order by amount`
      const asked = () => calls.filter((call) => call.startsWith('PATCH'))
      const syncArgs = { confirmado: true }

      await t.step('Status: every account, no secret', async () => {
        const { contas } = await use('status_pluggy', {}, reader)
        assert.deepEqual(
          Object.fromEntries(
            contas.map((conta: { cartao: string; situacao: string }) => [
              conta.cartao,
              conta.situacao,
            ]),
          ),
          { Alfa: 'ok', Beta: 'reconectar', Gama: 'indisponivel' },
        )
        const down = contas.find(
          (conta: { cartao: string }) => conta.cartao === 'Beta',
        )
        assert.match(down.erro, /meu\.pluggy\.ai/)
        assert.deepEqual(asked(), [])
      })

      await t.step('A read token never syncs', async () => {
        calls.length = 0
        await use('sincronizar_pluggy', syncArgs, reader, true)
        assert.deepEqual(calls, [])
        const bill = await use(
          'fatura_banco',
          { cartao_id: alfa, mes: closedMonth, sincronizar_antes: true },
          reader,
        )
        assert.deepEqual(asked(), [])
        assert.equal(bill.sincronizacao, null)
        assert.match(bill.avisos.join(' '), /só de leitura/)
        assert.equal((await expenses()).length, 2)
        await use('sincronizar_pluggy', {}, token, true)
      })

      await t.step('The bill, line by line, without saving', async () => {
        const bill = await use(
          'fatura_banco',
          { cartao_id: alfa, mes: closedMonth },
          reader,
        )
        assert.deepEqual(
          bill.lancamentos.map(
            (line: { descricao: string; valor: number; situacao: string }) => [
              line.descricao,
              line.valor,
              line.situacao,
            ],
          ),
          [
            ['MERCADO', 8000, 'lancado'],
            ['PIX [número oculto]', 12000, 'so_no_banco'],
            ['PAGAMENTO RECEBIDO', -50000, 'nao_conta_como_gasto'],
            ['CURSO 01/03', 5000, 'so_no_banco'],
          ],
        )
        assert.equal(bill.banco.situacao, 'fechada')
        assert.equal(bill.banco.total, 30000)
        assert.equal(bill.banco.soma_das_compras, 25000)
        assert.equal(bill.banco.falta_explicar, 5000)
        assert.equal(bill.banco.limite_disponivel, 123456)
        assert.equal(bill.banco.vencimento, closedDue)
        assert.deepEqual(
          bill.so_no_aerarium.map((x: { descricao: string }) => x.descricao),
          ['Só no app'],
        )
        assert.ok(bill.ultima_sincronizacao)
        const open = await use('fatura_banco', {
          cartao_id: alfa,
          mes: openMonth,
        })
        assert.equal(open.banco.situacao, 'aberta')
        assert.equal(open.banco.total, null)
        assert.equal(open.lancamentos[0].pendente, true)
        assert.equal(open.divisao, null)
        assert.deepEqual(
          open.parcelas_esperadas.map(
            (part: { descricao: string; parcela: string; valor: number }) => [
              part.descricao,
              part.parcela,
              part.valor,
            ],
          ),
          [['CURSO', '2/3', 5000]],
        )
        assert.equal((await expenses()).length, 2)
      })

      await t.step('Sync: one bank failing does not stop another', async () => {
        const done = await use('sincronizar_pluggy', syncArgs)
        assert.equal(done.contas_sincronizadas, 1)
        // Two purchases and one plan.
        assert.equal(done.transacoes_novas, 3)
        assert.equal(done.transacoes_atualizadas, 1)
        const of = (name: string) =>
          done.contas.find((c: { contas: string[] }) => c.contas.includes(name))
        assert.deepEqual(
          of('Alfa').faturas.map((f: { mes: string; total: number }) => [
            f.mes,
            f.total,
          ]),
          [[closedMonth, 30000]],
        )
        assert.match(of('Beta').erro, /reconectar/)
        assert.ok(of('Gama').erro)
        const saved = await expenses()
        assert.equal(saved.length, 4)
        // Launched by hand: joined to the bank's, never doubled.
        const joined = saved.find((row) => Number(row.amount) === 80)!
        assert.ok(joined.bank)
        assert.equal(joined.note, 'Mercado do mês')
        // The bill's payment is not a purchase.
        assert.ok(!saved.some((row) => Number(row.amount) >= 500))
        const [incomes] =
          await sql`select count(*)::int as n from public.incomes where user_id=${user}`
        assert.equal(incomes.n, 0)
      })

      await t.step('Again: nothing doubled', async () => {
        const [before] =
          await sql`select count(*)::int as n from public.bank_records where user_id=${user}`
        const done = await use('sincronizar_pluggy', {
          ...syncArgs,
          cartao_id: alfa,
        })
        assert.equal(done.contas.length, 1)
        assert.equal(done.transacoes_novas, 0)
        assert.equal(done.transacoes_atualizadas, 0)
        assert.deepEqual(done.disponivel_que_mudou, [])
        assert.equal((await expenses()).length, 4)
        const [after] =
          await sql`select count(*)::int as n from public.bank_records where user_id=${user}`
        assert.equal(after.n, before.n)
      })

      await t.step('A total typed by hand stays, and is told', async () => {
        await sql`update public.invoices set bank_total=290 where id=${invoice.id}`
        const done = await use('sincronizar_pluggy', {
          ...syncArgs,
          cartao_id: alfa,
        })
        const [conflict] = done.contas[0].conflitos
        assert.equal(conflict.total_no_aerarium, 29000)
        assert.equal(conflict.total_no_banco, 30000)
        assert.match(conflict.resultado, /mantido/)
        const [row] =
          await sql`select bank_total from public.invoices where id=${invoice.id}`
        assert.equal(Number(row.bank_total), 290)
      })

      await t.step('A total adjusted over the bank’s, and back', async () => {
        const at = { cartao_id: alfa, mes: closedMonth }
        const adjust = (args: object, fail = false, pat = token) =>
          use(
            'ajustar_total_banco',
            { ...at, confirmado: true, ...args },
            pat,
            fail,
          )
        const bill = () => use('fatura_banco', at, reader)
        const row = async () =>
          (
            await sql`select bank_total::float as bank,bank_total_manual::float as manual,bank_total_reason as reason
 from public.invoices where id=${invoice.id}`
          )[0]
        const split = async () => {
          const { faturas } = await use('faturas', { mes: closedMonth })
          const { meu, pai, outras_pessoas, total_banco, origem_total } =
            faturas.find((item: { id: string }) => item.id === invoice.id)
          return { meu, pai, outras_pessoas, total_banco, origem_total }
        }
        const launches = async () =>
          JSON.stringify([
            await sql`select * from public.invoice_expenses where user_id=${user} order by id`,
            await sql`select * from public.installment_plans where user_id=${user} order by id`,
          ])
        // Back to what the bank sent.
        await sql`update public.invoices set bank_total=300 where id=${invoice.id}`
        await sql`update public.bank_accounts set credit_limit=2000 where user_id=${user} and card_id=${alfa}`
        const saved = await launches()
        const original = await split()
        assert.equal(original.total_banco, 30000)
        assert.equal(original.origem_total, 'pluggy')

        await adjust({ total: 28000 }, true, reader)
        await adjust({ total: 28000 }, true, foreign)
        await adjust({ total: 28000, confirmado: false }, true)
        for (const total of [-1, 1.5]) await adjust({ total }, true)
        assert.match(await adjust({ total: 200001 }, true), /limite do cartão/)
        assert.match(await adjust({ total: null }, true), /não tem ajuste/)
        assert.match(
          await adjust({ total: 100, cartao_id: beta }, true),
          /não tem fatura/,
        )
        assert.deepEqual(await split(), original)

        // Adjusted: only the split follows it.
        const args = {
          total: 28000,
          motivo: `Pluggy atrasada ${CPF}`,
          chave_idempotencia: 'ajuste',
        }
        const done = await adjust(args)
        assert.deepEqual(await adjust(args), done)
        assert.equal(done.total_anterior, 30000)
        assert.equal(done.origem_anterior, 'pluggy')
        assert.equal(done.total_novo, 28000)
        assert.equal(done.origem_total, 'manual')
        assert.equal(done.total_pluggy, 30000)
        const lower = {
          ...original,
          pai: original.pai - 2000,
          total_banco: 28000,
          origem_total: 'manual',
        }
        assert.deepEqual(done.divisao, {
          eu: lower.meu,
          pai: lower.pai,
          outras_pessoas: lower.outras_pessoas,
        })
        assert.deepEqual(await split(), lower)
        assert.equal(await launches(), saved)
        const shown = await bill()
        assert.equal(shown.banco.total, 28000)
        assert.equal(shown.banco.origem_total, 'manual')
        assert.equal(shown.banco.total_pluggy, 30000)
        assert.equal(shown.banco.falta_explicar, 3000)
        assert.equal(shown.divisao.pai, lower.pai)
        assert.match(
          shown.avisos.join(' '),
          /ajustado à mão: R\$\s280,00\. Na Pluggy está R\$\s300,00\. Motivo: Pluggy atrasada \[número oculto\]/,
        )

        // The bank sends another total: kept, and told.
        banks.alfa.total = 295
        const other = await use('sincronizar_pluggy', {
          ...syncArgs,
          cartao_id: alfa,
        })
        const [conflict] = other.contas[0].conflitos
        assert.equal(conflict.total_no_aerarium, 28000)
        assert.equal(conflict.total_no_banco, 29500)
        assert.match(conflict.resultado, /ajustado à mão foi mantido/)
        assert.equal((await row()).bank, 295)
        assert.equal((await row()).manual, 280)
        assert.deepEqual(await split(), lower)

        // Undone: the bank's, as it is now.
        const undone = await adjust({ total: null })
        assert.equal(undone.total_anterior, 28000)
        assert.equal(undone.total_novo, 29500)
        assert.equal(undone.origem_total, 'pluggy')
        assert.deepEqual(await row(), { bank: 295, manual: null, reason: null })
        assert.equal((await bill()).banco.origem_total, 'pluggy')
        // The same as the bank's is no adjustment.
        assert.equal((await adjust({ total: 29500 })).origem_total, 'pluggy')
        assert.equal((await row()).manual, null)

        const history =
          await sql`select token_id,before_state,after_state from private.mcp_audit
 where user_id=${user} and operation='ajustar_total_banco' and outcome='ok' order by id`
        assert.deepEqual(
          history.map((entry) => [
            Number(
              entry.before_state.bank_total_manual ??
                entry.before_state.bank_total,
            ),
            Number(
              entry.after_state.bank_total_manual ??
                entry.after_state.bank_total,
            ),
            entry.after_state.origin,
          ]),
          [
            [300, 280, 'manual'],
            [280, 295, 'pluggy'],
            [295, 295, 'pluggy'],
          ],
        )
        assert.ok(history.every((entry) => entry.token_id))
        assert.ok(!JSON.stringify(history).includes('atrasada'))
      })

      await t.step('The bank agrees: the adjustment goes away', async () => {
        await sql`update public.invoices set bank_total=300,bank_total_manual=280,bank_total_reason='Teste' where id=${invoice.id}`
        banks.alfa.total = 280
        const done = await use('sincronizar_pluggy', {
          ...syncArgs,
          cartao_id: alfa,
        })
        assert.deepEqual(done.contas[0].conflitos, [])
        assert.match(done.contas[0].avisos.join(' '), /confirmou o total/)
        const [row] =
          await sql`select bank_total_manual as manual,bank_total_reason as reason from public.invoices where id=${invoice.id}`
        assert.deepEqual(row, { manual: null, reason: null })
        banks.alfa.total = 300
      })

      await t.step('Already updating: not asked again', async () => {
        calls.length = 0
        banks.alfa.status = 'UPDATING'
        const done = await use('sincronizar_pluggy', {
          ...syncArgs,
          cartao_id: alfa,
        })
        assert.deepEqual(asked(), [])
        assert.equal(done.contas[0].situacao, 'atualizando')
        assert.match(done.contas[0].avisos[0], /em andamento/)
        banks.alfa.status = 'UPDATED'
      })

      await t.step('What fails halfway is undone, only there', async () => {
        banks.gama = {
          status: 'UPDATED',
          total: 40,
          transactions: [
            purchase('BOA', 40, -2),
            purchase('IMPOSSIVEL', 99_999_999_999, -1),
          ],
        }
        banks.alfa.transactions.push(purchase('FARMACIA', 35, -2))
        const done = await use('sincronizar_pluggy', syncArgs)
        const gamaResult = done.contas.find((c: { contas: string[] }) =>
          c.contas.includes('Gama'),
        )
        assert.match(gamaResult.erro, /Nada dela foi gravado/)
        assert.equal(done.transacoes_novas, 1)
        const saved = await expenses()
        assert.ok(saved.some((row) => row.description === 'FARMACIA'))
        assert.ok(!saved.some((row) => row.description === 'BOA'))
      })

      await t.step('Purchases off in the app: only totals', async () => {
        await sql`update public.user_settings set bank_purchases=false where user_id=${user}`
        banks.alfa.transactions.push(purchase('NAO ENTRA', 77, -1))
        const count = (await expenses()).length
        const bill = await use('fatura_banco', {
          cartao_id: alfa,
          mes: openMonth,
          sincronizar_antes: true,
        })
        assert.equal(bill.sincronizacao.transacoes_novas, 0)
        assert.match(bill.sincronizacao.compras_do_banco, /desligadas/)
        assert.ok(
          bill.lancamentos.some(
            (line: { descricao: string; situacao: string }) =>
              line.descricao === 'NAO ENTRA' && line.situacao === 'so_no_banco',
          ),
        )
        assert.equal((await expenses()).length, count)
      })

      await t.step(
        'A card not linked: only to look, by its account',
        async () => {
          const [row] =
            await sql`select id from public.bank_accounts where user_id=${user} and card_id=${alfa}`
          const [taken] =
            await sql`select id from public.bank_accounts where user_id=${user} and card_id=${gama}`
          await sql`update public.bank_accounts set card_id=null where id=${row.id}`
          const args = { cartao_id: alfa, mes: openMonth }
          assert.match(await use('fatura_banco', args, token, true), /conta_id/)
          const count = (await expenses()).length
          const bill = await use('fatura_banco', {
            ...args,
            conta_id: row.id,
            sincronizar_antes: true,
          })
          assert.ok(bill.lancamentos.length > 0)
          assert.match(bill.avisos.join(' '), /só consulta/)
          assert.equal(bill.sincronizacao.transacoes_novas, 0)
          assert.equal((await expenses()).length, count)
          const [still] =
            await sql`select card_id from public.bank_accounts where id=${row.id}`
          assert.equal(still.card_id, null)
          await use(
            'fatura_banco',
            { ...args, conta_id: taken.id },
            token,
            true,
          )
          await use(
            'fatura_banco',
            { ...args, conta_id: row.id },
            foreign,
            true,
          )
          await sql`update public.bank_accounts set card_id=${alfa} where id=${row.id}`
        },
      )

      await t.step('Input, another account, limit and audit', async () => {
        const mes = closedMonth
        await use('fatura_banco', { cartao_id: loose, mes }, token, true)
        await use('fatura_banco', { cartao_id: alfa, mes }, foreign, true)
        await use(
          'sincronizar_pluggy',
          { ...syncArgs, cartao_id: alfa },
          foreign,
          true,
        )
        assert.deepEqual((await use('status_pluggy', {}, foreign)).contas, [])
        // Never the first import, which has a preview in the app.
        assert.match(
          await use('sincronizar_pluggy', syncArgs, foreign, true),
          /primeira busca/,
        )
        await sql`delete from private.mcp_limits`
        for (let turn = 0; turn < 6; turn++)
          await raw('status_pluggy', {}, token)
        calls.length = 0
        const limited = await raw('status_pluggy', {}, token)
        assert.ok(limited.isError)
        assert.match(limited.content[0].text, /Muitos pedidos/)
        assert.deepEqual(calls, [])
        const audit =
          await sql`select operation,outcome,after_state from private.mcp_audit where user_id=${user}`
        assert.ok(
          audit.some(
            (row) =>
              row.operation === 'sincronizar_pluggy' &&
              row.outcome === 'forbidden',
          ),
        )
        assert.ok(
          audit.some(
            (row) =>
              row.operation === 'sincronizar_pluggy' &&
              row.after_state?.novas === 3,
          ),
        )
        assert.ok(!JSON.stringify(audit).includes(CPF))
      })
      throw rollback
    })
  } catch (e) {
    if (e !== rollback) throw e
  } finally {
    await db.end()
  }
})
