import { z } from 'npm:zod@4.1.12'
import * as rules from '../_shared/bankRules.gen.js'
import { uuid, type Scope, type Tx } from '../_shared/mcpSecurity.ts'
import { ownerClient } from '../_shared/ownerClient.ts'
import {
  connectPluggy,
  itemIds,
  pluggyReady,
  type Pluggy,
} from '../_shared/pluggy.ts'
import { checkReferences, InputError, month } from './read.ts'
import { reais } from './bankTotal.ts'

// The bank (Meu Pluggy) for the MCP tools. Reading the bank happens before the
// database transaction, so a slow bank holds nothing; importing uses the app's
// own rules (../_shared/bankRules.gen.js), as the owner, under RLS.

type Cards = Awaited<ReturnType<Pluggy['cards']>>
export type ItemRead = {
  itemId: string
  status: string | null
  lastUpdatedAt: string | null
  /** The bank was asked to look now, by this call. */
  asked: boolean
  /** It was already looking: nothing was asked again. */
  busy: boolean
  data: Cards | null
}
export type BankGateway = {
  ready: boolean
  items: string[]
  read: (
    ids: string[],
    options: { refresh: boolean; from: string | null },
  ) => Promise<ItemRead[]>
}
export type Context = {
  scopes: Scope[]
  items?: ItemRead[]
  failure?: Error
}
type Reading = { ids: string[]; refresh: boolean; from: string | null }

const RECONNECT = ['LOGIN_ERROR', 'WAITING_USER_INPUT']
/** Clients give up after about a minute. */
const WAIT_MS = 40_000
const STEP_MS = 4000

export function pluggyGateway(
  env: (name: string) => string,
  ask: typeof fetch = fetch,
  pause = (ms: number) => new Promise((done) => setTimeout(done, ms)),
): BankGateway {
  return {
    ready: pluggyReady(env),
    items: itemIds(env),
    async read(ids, { refresh, from }) {
      const down = (itemId: string): ItemRead => ({
        itemId,
        status: null,
        lastUpdatedAt: null,
        asked: false,
        busy: false,
        data: null,
      })
      const pluggy = await connectPluggy(env, ask).catch(() => null)
      if (!pluggy) return ids.map(down)
      // One bank with a problem never stops the others.
      return Promise.all(
        ids.map(async (itemId) => {
          try {
            let item = await pluggy.item(itemId)
            const busy = refresh && item.status === 'UPDATING'
            let asked = false
            if (refresh && !busy && !RECONNECT.includes(item.status)) {
              asked = (await pluggy.refresh(itemId)).ok
              for (let past = 0; asked && past < WAIT_MS; past += STEP_MS) {
                await pause(STEP_MS)
                item = await pluggy.item(itemId)
                if (item.status !== 'UPDATING') break
              }
            }
            return {
              itemId,
              status: item.status,
              lastUpdatedAt: item.lastUpdatedAt ?? null,
              asked,
              busy,
              data: from ? await pluggy.cards(itemId, from) : null,
            }
          } catch {
            return down(itemId)
          }
        }),
      )
    },
  }
}

// ---------- what the tools take ----------

export const syncInput = z.strictObject({
  cartao_id: uuid.optional(),
  conta_id: uuid.optional(),
  confirmado: z.literal(true).describe('Somente após confirmação do usuário'),
})
export const billInput = z.strictObject({
  cartao_id: uuid,
  conta_id: uuid
    .optional()
    .describe(
      'Só se o cartão não estiver ligado ao banco: a conta dele em status_pluggy.',
    ),
  mes: month,
  sincronizar_antes: z
    .boolean()
    .default(false)
    .describe('Pede dados novos ao banco antes. Precisa do escopo write.'),
})

type AccountRow = {
  id: string
  pluggy_account_id: string
  item_id: string
  name: string
  card_id: string | null
  card: string | null
  credit_limit: string | null
  available_limit: string | null
}
const accountRows = (sql: Tx, user: string) =>
  sql<
    AccountRow[]
  >`select a.id,a.pluggy_account_id,a.item_id,a.name,a.card_id,c.name as card,
 (a.credit_limit*100)::bigint as credit_limit,(a.available_limit*100)::bigint as available_limit
 from public.bank_accounts a left join public.cards c on c.id=a.card_id and c.user_id=a.user_id
 where a.user_id=${user} order by a.name,a.id`

async function chosen(
  sql: Tx,
  user: string,
  input: { cartao_id?: string; conta_id?: string },
) {
  if (input.cartao_id && input.conta_id)
    throw new InputError('Informe cartao_id ou conta_id, não os dois.')
  await checkReferences(sql, user, { cartao_id: input.cartao_id })
  const rows = (await accountRows(sql, user)).filter(
    (row) =>
      (!input.cartao_id || row.card_id === input.cartao_id) &&
      (!input.conta_id || row.id === input.conta_id),
  )
  if (input.conta_id && !rows.length)
    throw new InputError('Conta não encontrada. Consulte status_pluggy.')
  if (input.cartao_id && !rows.length)
    throw new InputError(
      'Este cartão não está ligado ao banco no app. Só para ver a fatura, use fatura_banco com a conta_id dele em status_pluggy, depois de confirmar com a pessoa qual é.',
    )
  return rows
}
/** The bill's account: the card's, or one not linked to any card, just to look. */
async function billAccounts(
  sql: Tx,
  user: string,
  input: { cartao_id: string; conta_id?: string },
) {
  if (!input.conta_id) return chosen(sql, user, { cartao_id: input.cartao_id })
  await checkReferences(sql, user, { cartao_id: input.cartao_id })
  const rows = await chosen(sql, user, { conta_id: input.conta_id })
  if (rows[0].card_id && rows[0].card_id !== input.cartao_id)
    throw new InputError('Essa conta é de outro cartão.')
  return rows
}
function ready(bank: BankGateway) {
  if (!bank.ready)
    throw new InputError('O Open Finance não está ligado neste ambiente.')
}
const today = () => rules.today() as string

export async function readStatus(
  sql: Tx,
  user: string,
  _input: unknown,
  bank: BankGateway,
): Promise<Reading> {
  ready(bank)
  // The ones in the app too: a connection can be off the server's list.
  const rows = await accountRows(sql, user)
  return {
    ids: [...new Set([...bank.items, ...rows.map((row) => row.item_id)])],
    refresh: false,
    from: null,
  }
}
export async function readSync(
  sql: Tx,
  user: string,
  input: z.infer<typeof syncInput>,
  bank: BankGateway,
): Promise<Reading> {
  ready(bank)
  const all = !input.cartao_id && !input.conta_id
  const rows = await chosen(sql, user, input)
  return {
    ids: all ? bank.items : [...new Set(rows.map((row) => row.item_id))],
    refresh: true,
    from: rules.syncFrom(today()) as string,
  }
}
export async function readBill(
  sql: Tx,
  user: string,
  input: z.infer<typeof billInput>,
  bank: BankGateway,
  scopes: Scope[],
): Promise<Reading> {
  ready(bank)
  const rows = await billAccounts(sql, user, input)
  // A year back: an installment can come dated on the day of the purchase.
  const [year, number] = input.mes.split('-').map(Number)
  const start = new Date(Date.UTC(year, number - 13, 1))
    .toISOString()
    .slice(0, 10)
  const usual = rules.syncFrom(today()) as string
  return {
    ids: [...new Set(rows.map((row) => row.item_id))],
    refresh: input.sincronizar_antes && scopes.includes('write'),
    from: start < usual ? start : usual,
  }
}

// ---------- plain words ----------

/** "2026-12-25T03:10-03:00": São Paulo, where the owner is. */
const moment = (instant: string | null) =>
  instant
    ? new Date(Date.parse(instant) - 3 * 3_600_000).toISOString().slice(0, 16) +
      '-03:00'
    : null
const STALE_MS = 36 * 3_600_000
const isStale = (instant: string | null) =>
  !instant || Date.now() - Date.parse(instant) > STALE_MS

function situation(item: ItemRead | undefined) {
  if (!item?.status) return 'indisponivel'
  if (item.status === 'UPDATING') return 'atualizando'
  if (RECONNECT.includes(item.status)) return 'reconectar'
  if (item.status === 'OUTDATED') return 'banco_nao_respondeu'
  return 'ok'
}
const PROBLEMS: Record<string, string> = {
  indisponivel: 'Não consegui falar com a Pluggy sobre esta conta agora.',
  reconectar:
    'A conexão com o banco caiu. A pessoa precisa reconectar em meu.pluggy.ai. Nunca peça a senha do banco.',
  banco_nao_respondeu: 'O banco não respondeu na última tentativa.',
}
const problem = (item: ItemRead | undefined) =>
  PROBLEMS[situation(item)] ?? null

/** Every connection the tool should have read, or why it could not. */
function readItems(context: Context) {
  if (context.failure) throw context.failure
  if (!context.items)
    throw new InputError('Muitos pedidos ao banco. Espere um minuto.')
  return context.items
}

export async function status(
  sql: Tx,
  user: string,
  _input: unknown,
  context: Context,
) {
  const items = readItems(context)
  const rows = await accountRows(sql, user)
  const contas = rows.map((row) => {
    const item = items.find((entry) => entry.itemId === row.item_id)
    return {
      conta_id: row.id,
      nome: rules.hideDocuments(row.name),
      cartao_id: row.card_id,
      cartao: row.card,
      situacao: situation(item),
      ultima_sincronizacao: moment(item?.lastUpdatedAt ?? null),
      dado_velho: isStale(item?.lastUpdatedAt ?? null),
      erro: problem(item),
    }
  })
  // Connected, but no card of it came into the app yet.
  const novas = items.filter(
    (item) => !rows.some((row) => row.item_id === item.itemId),
  ).length
  return { data: { contas, conexoes_sem_conta_no_app: novas } }
}

// ---------- importing ----------

type Finance = {
  cards: {
    id: string
    name: string
    closingDay: number | null
    dueDay?: number | null
  }[]
  invoices: {
    id: string
    cardId: string
    month: string
    otherAmount: number
    bankTotal?: number | null
    bankTotalManual?: number | null
    bankTotalReason?: string | null
    paid: boolean
  }[]
  bankAccounts: { id: string; pluggyAccountId: string; cardId: string | null }[]
  bankRecords: {
    externalId: string
    amount: number | null
    refId?: string | null
  }[]
  otherPerson?: string | null
  dueNextMonth?: boolean
  bankPurchases?: boolean
}
type Op = { run: () => Promise<void>; apply: (finance: Finance) => Finance }
type Bill = { id: string; accountId: string; dueDate: string; total: number }
type Planned = {
  records: unknown[]
  bankTotals: { invoiceId: string; bankTotal: number }[]
  invoiceTotals: unknown[]
  settledTotals: string[]
  links: unknown[]
  planLinks: unknown[]
  moves: unknown[]
  notices: string[]
}

const load = () => rules.loadFinance() as unknown as Promise<Finance>

/** One connection, exactly as the app does when it looks at the bank. */
async function importItem(read: Cards, only: Set<string> | null) {
  const accounts = read.accounts.filter((item) => !only || only.has(item.id))
  const ids = new Set(accounts.map((item) => item.id))
  const since = rules.syncFrom(today()) as string
  const data = {
    items: [],
    accounts,
    // Never further back than the app looks, whatever the tool had read.
    transactions: read.transactions.filter(
      (item) => ids.has(item.accountId) && item.date.slice(0, 10) >= since,
    ),
    bills: read.bills.filter((item) => ids.has(item.accountId)),
  }
  let finance = await load()
  const step = async (op: unknown) => {
    if (!op) return
    await (op as Op).run()
    finance = (op as Op).apply(finance)
  }
  const ops = rules.bankOps as unknown as Record<
    'addAccounts' | 'updateLimits' | 'fillCardDays',
    (finance: Finance, data: unknown) => unknown
  > & { apply: (result: Planned) => Op }
  await step(ops.addAccounts(finance, data))
  await step(ops.updateLimits(finance, data))
  await step(ops.fillCardDays(finance, data))

  const plan = rules.planSync as unknown as (
    finance: Finance,
    data: unknown,
    day: string,
  ) => Planned
  const result = plan(finance, data, today())
  const cardName = (id: string) =>
    finance.cards.find((item) => item.id === id)?.name ?? null

  // Totals typed by hand: what the import kept, and what it replaced.
  const conflitos: unknown[] = []
  const input = (
    rules.importInput as unknown as (
      finance: Finance,
      data: unknown,
    ) => { bills: Bill[] }
  )(finance, data)
  for (const bill of input.bills) {
    const cardId = finance.bankAccounts.find(
      (item) => item.pluggyAccountId === bill.accountId,
    )?.cardId
    const mes = rules.billMonth(bill.dueDate, finance.dueNextMonth ?? false)
    const invoice = finance.invoices.find(
      (item) => item.cardId === cardId && item.month === mes,
    )
    const manual = invoice?.bankTotalManual
    if (invoice && manual != null) {
      if (manual !== bill.total)
        conflitos.push({
          cartao: cardName(invoice.cardId),
          mes,
          total_no_aerarium: manual,
          total_no_banco: bill.total,
          resultado:
            'O total ajustado à mão foi mantido. Pergunte se a pessoa quer desfazer o ajuste.',
        })
      continue
    }
    if (invoice?.bankTotal == null || invoice.bankTotal === bill.total) continue
    const seen = finance.bankRecords.find(
      (item) => item.externalId === `bill:${bill.id}`,
    )
    if (seen && seen.amount === invoice.bankTotal) continue
    conflitos.push({
      cartao: cardName(invoice.cardId),
      mes,
      total_no_aerarium: invoice.bankTotal,
      total_no_banco: bill.total,
      resultado: result.bankTotals.some((item) => item.invoiceId === invoice.id)
        ? 'O total digitado antes de a fatura fechar foi trocado pelo do banco, como o app faz.'
        : 'O total digitado à mão foi mantido.',
    })
  }

  if (
    result.records.length ||
    result.bankTotals.length ||
    result.invoiceTotals.length ||
    result.settledTotals.length ||
    result.moves.length
  )
    await step(ops.apply(result))
  const summary = (
    rules.importSummary as unknown as (result: Planned) => {
      expenses: number
      plans: number
    }
  )(result)
  return {
    novas: summary.expenses + summary.plans,
    atualizadas:
      result.links.length + result.planLinks.length + result.moves.length,
    faturas: result.bankTotals.map((total) => {
      const invoice = finance.invoices.find(
        (item) => item.id === total.invoiceId,
      )!
      return {
        cartao_id: invoice.cardId,
        cartao: cardName(invoice.cardId),
        mes: invoice.month,
        total: total.bankTotal,
      }
    }),
    conflitos,
    avisos: result.notices,
  }
}

export async function sync(
  sql: Tx,
  user: string,
  input: { cartao_id?: string; conta_id?: string },
  context: Context,
) {
  const items = readItems(context)
  // One import at a time for this account; the bank ids are unique anyway.
  await sql`select pg_advisory_xact_lock(hashtextextended(${'bank-sync:' + user},0))`
  const [state] = await sql`select
 exists(select 1 from public.bank_records where user_id=${user}) as started,
 coalesce((select bank_purchases from public.user_settings where user_id=${user}),true) as purchases`
  // The first one is done in the app, with a preview.
  if (!state.started)
    throw new InputError(
      'Faça a primeira busca do banco pelo app, em Ajustes, na aba Bancos.',
    )
  const rows = await chosen(sql, user, input)
  const only =
    input.cartao_id || input.conta_id
      ? new Set(rows.map((row) => row.pluggy_account_id))
      : null
  const available = async () =>
    new Map(
      (
        await sql`select to_char(ref,'YYYY-MM') as mes,(available*100)::bigint as cents
 from public.v_month_summary where user_id=${user}`
      ).map((row) => [row.mes as string, Number(row.cents)]),
    )
  const before = await available()

  const contas: ({ novas?: number; atualizadas?: number } & Record<
    string,
    unknown
  >)[] = []
  for (const item of items) {
    const names = rows
      .filter((row) => row.item_id === item.itemId)
      .map((row) => row.card ?? rules.hideDocuments(row.name))
    const head = {
      contas: names,
      situacao: situation(item),
      pediu_ao_banco: item.asked,
      ultima_sincronizacao: moment(item.lastUpdatedAt),
      dado_velho: isStale(item.lastUpdatedAt),
    }
    if (item.busy) {
      contas.push({
        ...head,
        erro: null,
        avisos: [
          'Já tem uma atualização em andamento. Tente de novo em um ou dois minutos.',
        ],
      })
      continue
    }
    if (!item.data || situation(item) === 'reconectar') {
      contas.push({ ...head, erro: problem(item) ?? PROBLEMS.indisponivel })
      continue
    }
    const data = item.data
    try {
      // Its own savepoint: what fails here is undone, the other banks stay.
      const done = await sql.savepoint((own) =>
        rules.withClient(ownerClient(own), () => importItem(data, only)),
      )
      const slow =
        item.status === 'UPDATING'
          ? 'O banco ainda está respondendo. Importei o que já tinha; tente de novo em um ou dois minutos.'
          : !item.asked
            ? 'A Pluggy não aceitou outro pedido agora (cerca de um por hora). Usei o último dado do banco.'
            : null
      contas.push({
        ...head,
        ...done,
        erro: null,
        avisos: [...(slow ? [slow] : []), ...done.avisos],
      })
    } catch {
      contas.push({
        ...head,
        erro: 'Não consegui importar esta conta. Nada dela foi gravado.',
      })
    }
  }
  const after = await available()
  const total = (field: 'novas' | 'atualizadas') =>
    contas.reduce((sum, conta) => sum + (conta[field] ?? 0), 0)
  const data = {
    contas,
    contas_sincronizadas: contas.filter((conta) => 'novas' in conta).length,
    transacoes_novas: total('novas'),
    transacoes_atualizadas: total('atualizadas'),
    compras_do_banco: state.purchases
      ? 'ligadas'
      : 'desligadas no app: só o total da fatura fechada é gravado. Use fatura_banco para ver as compras.',
    disponivel_que_mudou: [...after]
      .filter(([mes, cents]) => before.get(mes) !== cents)
      .map(([mes, depois]) => ({ mes, antes: before.get(mes) ?? 0, depois })),
  }
  return {
    data,
    after: {
      contas: data.contas_sincronizadas,
      novas: data.transacoes_novas,
      atualizadas: data.transacoes_atualizadas,
    },
  }
}

// ---------- the bill ----------

type Launched = {
  kind: 'expense' | 'installment' | 'subscription'
  id: string
  name: string
  amount: number
  who: string
  month: string
  day: string | null
  number: number | null
}
type Comparison = {
  lines: {
    id: string
    name: string
    day: string
    amount: number
    kind: 'purchase' | 'refund' | 'payment'
    installmentNumber: number | null
    totalInstallments: number | null
    placedBy: 'bank' | 'date' | 'installment'
    launched: Launched | null
  }[]
  onlyInApp: Launched[]
  expected: {
    name: string
    amount: number
    number: number
    totalInstallments: number
    launched: Launched | null
  }[]
  unexplained: number | null
  purchases: number
  refunds: number
  difference: number | null
}
const KINDS = {
  expense: 'compra',
  installment: 'parcela',
  subscription: 'assinatura',
  purchase: 'compra',
  refund: 'estorno',
  payment: 'pagamento',
}
const launchedOut = (item: Launched) => ({
  tipo: KINDS[item.kind],
  id: item.id,
  descricao: rules.hideDocuments(item.name),
  valor: item.amount,
  de_quem:
    item.who === 'me' ? 'eu' : item.who === 'other' ? 'pai' : 'outra_pessoa',
  mes: item.month,
  data: item.day,
})
const MAX_LINES = 300

export async function bill(
  sql: Tx,
  user: string,
  input: z.infer<typeof billInput>,
  context: Context,
) {
  const items = readItems(context)
  const avisos: string[] = []
  let synced: Awaited<ReturnType<typeof sync>> | null = null
  if (input.sincronizar_antes) {
    if (context.scopes.includes('write'))
      synced = await sync(
        sql,
        user,
        input.conta_id
          ? { conta_id: input.conta_id }
          : { cartao_id: input.cartao_id },
        context,
      )
    else
      avisos.push(
        'Não sincronizei: este token é só de leitura. Mostrei o último dado do banco.',
      )
  }
  const sincronizacao = synced?.data ?? null
  const rows = await billAccounts(sql, user, input)
  const finance = (await rules.withClient(ownerClient(sql), load)) as Finance
  const nextMonth = finance.dueNextMonth ?? false
  const card = finance.cards.find((item) => item.id === input.cartao_id)!
  const invoice = finance.invoices.find(
    (item) => item.cardId === card.id && item.month === input.mes,
  )
  const parts = invoice
    ? (rules.invoiceTotals(invoice as never, finance as never) as {
        mine: number
        otherShare: number
        peopleShare: number
      })
    : null

  // The bank account of this card; with two, the one that has this bill.
  const linked = rows.flatMap((row) => {
    const item = items.find((entry) => entry.itemId === row.item_id)
    const raw = item?.data?.accounts.find(
      (entry) => entry.id === row.pluggy_account_id,
    )
    if (!item?.data || !raw) return []
    const bank = (
      rules.importInput as unknown as (
        finance: Finance,
        data: unknown,
      ) => {
        accounts: {
          pluggyAccountId: string
          dueDate: string | null
          closeDate: string | null
        }[]
        transactions: unknown[]
        bills: Bill[]
      }
    )(finance, { ...item.data, accounts: [raw] })
    const closed = bank.bills.find(
      (entry) =>
        entry.accountId === raw.id &&
        rules.billMonth(entry.dueDate, nextMonth) === input.mes,
    )
    return [{ row, item, bank, closed, raw }]
  })
  const source = linked.find((entry) => entry.closed) ?? linked[0]
  const item =
    source?.item ?? items.find((entry) => entry.itemId === rows[0].item_id)
  const erro = problem(item)
  if (erro) avisos.push(erro)
  if (linked.length > 1)
    avisos.push(
      'Este cartão tem mais de uma conta no banco. Mostrei uma delas.',
    )
  // The total set by hand counts over the bank's, which is still shown.
  const manual = invoice?.bankTotalManual ?? null
  const sent = finance.bankRecords.some(
    (entry) =>
      entry.refId === invoice?.id && entry.externalId.startsWith('bill:'),
  )
  const typed = sent ? null : (invoice?.bankTotal ?? null)
  const pluggy =
    source?.closed?.total ?? (sent ? (invoice?.bankTotal ?? null) : null)
  const total = manual ?? pluggy ?? typed
  const totals = {
    total,
    origem_total:
      manual !== null
        ? 'manual'
        : pluggy !== null
          ? 'pluggy'
          : typed !== null
            ? 'manual'
            : null,
    total_pluggy: pluggy,
  }
  if (manual !== null)
    avisos.push(
      `O total desta fatura foi ajustado à mão: ${reais(manual)}. ${pluggy === null ? 'A Pluggy ainda não mandou o dela.' : `Na Pluggy está ${reais(pluggy)}.`}${invoice!.bankTotalReason ? ` Motivo: ${rules.hideDocuments(invoice!.bankTotalReason)}` : ''}`,
    )
  const base = {
    origem: 'Banco, pela Pluggy (Open Finance)',
    ultima_sincronizacao: moment(item?.lastUpdatedAt ?? null),
    dado_velho: isStale(item?.lastUpdatedAt ?? null),
    cartao_id: card.id,
    cartao: card.name,
    mes: input.mes,
    divisao: parts && {
      eu: parts.mine,
      pai: parts.otherShare,
      outras_pessoas: parts.peopleShare,
    },
    paga_no_aerarium: invoice?.paid ?? false,
  }
  if (!rows[0].card_id)
    avisos.push(
      'Esta conta do banco não está ligada ao cartão no app: é só consulta, nada dela é importado.',
    )
  if (!parts)
    avisos.push('Esta fatura ainda não existe no Aerarium: sem divisão.')
  if (!source) {
    avisos.push('Sem dados do banco para este cartão agora.')
    return {
      data: { ...base, banco: null, avisos, sincronizacao },
      after: synced?.after,
    }
  }

  const { bank, closed, raw, row } = source
  const account = bank.accounts[0]
  const open = rules.openBillMonth(account, card, today(), nextMonth) as string
  const isOpen = !closed && input.mes >= open
  const result = (
    rules.compareBill as unknown as (
      state: unknown,
      bank: unknown,
      month: string,
    ) => Comparison
  )(
    { ...finance, card },
    {
      account,
      transactions: bank.transactions,
      bills:
        manual === null
          ? bank.bills
          : bank.bills.map((entry) =>
              entry === closed ? { ...entry, total: manual } : entry,
            ),
    },
    input.mes,
  )
  // Set by hand before the bank closed it: there is no bill to compare with.
  if (manual !== null && !closed) {
    result.difference = manual - result.purchases + result.refunds
    result.unexplained =
      result.difference -
      result.expected.reduce((sum, part) => sum + part.amount, 0)
  }
  const pending = new Set(
    source.item
      .data!.transactions.filter((entry) => entry.pending)
      .map((entry) => entry.id),
  )
  if (result.lines.some((line) => line.placedBy === 'date'))
    avisos.push(
      'O banco só diz a fatura de cada compra depois do vencimento. Até lá, usei a data de fechamento: compras perto desse dia podem ser da fatura vizinha.',
    )
  if (result.lines.some((line) => line.placedBy === 'installment'))
    avisos.push(
      'Algumas parcelas vieram com data fora do fechamento. Coloquei nesta fatura porque cabem no total do banco (mes_provavel).',
    )
  if (!closed && !isOpen)
    avisos.push('O banco não mandou o total desta fatura fechada.')
  if (isOpen)
    avisos.push('A fatura está aberta: o total ainda muda até fechar.')
  if (result.expected.length)
    avisos.push(
      'O banco ainda não mandou algumas parcelas desta fatura. Calculei as esperadas pela fatura anterior (parcelas_esperadas). Elas não entram na soma e costumam chegar depois do vencimento.',
    )
  if (result.unexplained)
    avisos.push(
      'Mesmo com as parcelas esperadas, a soma não bate com o total da fatura. Pode ser juros, IOF, anuidade ou compra que a Pluggy não mandou. Confira o PDF do banco.',
    )
  if (result.lines.length > MAX_LINES)
    avisos.push(`Mostrei as primeiras ${MAX_LINES} linhas.`)
  if (finance.otherPerson && closed)
    avisos.push(
      'O que não foi lançado como do dono ou de outra pessoa conta como do Pai. O banco não sabe quem comprou: confirme antes de lançar.',
    )
  const dueDay = card.dueDay
  return {
    data: {
      ...base,
      banco: {
        situacao: closed ? 'fechada' : isOpen ? 'aberta' : 'fechada_sem_total',
        ...totals,
        soma_das_compras: result.purchases,
        estornos: result.refunds,
        falta_explicar: result.difference,
        falta_explicar_com_parcelas_esperadas: result.unexplained,
        vencimento:
          closed?.dueDate ??
          (input.mes === open ? account.dueDate : null) ??
          (dueDay
            ? rules.dueDate(input.mes as never, dueDay, nextMonth)
            : null),
        fechamento: input.mes === open && !closed ? account.closeDate : null,
        dia_de_fechamento: card.closingDay,
        limite:
          raw.creditLimit == null
            ? Number(row.credit_limit ?? 0) || null
            : Math.round(raw.creditLimit * 100),
        limite_disponivel:
          raw.availableLimit == null
            ? null
            : Math.round(raw.availableLimit * 100),
      },
      lancamentos: result.lines.slice(0, MAX_LINES).map((line) => ({
        data: line.day,
        descricao: rules.hideDocuments(line.name),
        valor: line.amount,
        tipo: KINDS[line.kind],
        parcela:
          (line.totalInstallments ?? 1) > 1
            ? `${line.installmentNumber ?? '?'}/${line.totalInstallments}`
            : null,
        pendente: pending.has(line.id),
        mes_provavel: line.placedBy === 'installment',
        situacao:
          line.kind !== 'purchase'
            ? 'nao_conta_como_gasto'
            : !line.launched
              ? 'so_no_banco'
              : line.launched.month === input.mes
                ? 'lancado'
                : 'lancado_em_outro_mes',
        no_aerarium: line.launched && launchedOut(line.launched),
      })),
      parcelas_esperadas: result.expected.map((part) => ({
        descricao: rules.hideDocuments(part.name),
        valor: part.amount,
        parcela: `${part.number}/${part.totalInstallments}`,
        no_aerarium: part.launched && launchedOut(part.launched),
      })),
      so_no_aerarium: result.onlyInApp.map(launchedOut),
      outros_gastos_sem_detalhe: invoice?.otherAmount ?? 0,
      avisos,
      sincronizacao,
    },
    after: synced?.after,
  }
}
