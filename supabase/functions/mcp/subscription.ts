import { z } from 'npm:zod@4.1.12'
import * as rules from '../_shared/bankRules.gen.js'
import { hash, uuid, type Tx } from '../_shared/mcpSecurity.ts'
import { ownerClient } from '../_shared/ownerClient.ts'
import { checkWindow } from './month.ts'
import { checkReferences, InputError, month } from './read.ts'
import { de_quem, descricao, valor } from './write.ts'

// Subscriptions, saved as the app's Assinaturas screen does (editOps, in
// ../_shared/bankRules.gen.js). One is always the owner's: the app has no
// "whose" for them. Every invoice from first_month on counts it by itself.

const key = z.string().trim().min(1).max(128).optional()
export const subscriptionInput = z.strictObject({
  descricao: descricao.max(120),
  valor: valor.describe('Valor de cada mês, em centavos inteiros'),
  cartao_id: uuid
    .optional()
    .describe(
      'Cartão em que ela é cobrada. Sem ele, não entra em nenhum total',
    ),
  de_quem: de_quem.describe('Só eu: no Aerarium assinatura é sempre do dono'),
  categoria_id: uuid.nullable().optional(),
  mes_inicio: month.describe(
    'Primeira fatura em que ela conta, em AAAA-MM. Não precisa existir',
  ),
  dia_cobranca: z
    .int()
    .min(1)
    .max(31)
    .optional()
    .describe(
      'Dia da cobrança, de 1 a 31. Sem ele, vale o primeiro dia da fatura',
    ),
  confirmado: z.literal(true).describe('Somente após confirmação do usuário'),
  chave_idempotencia: key,
})
export const listInput = z.strictObject({ cartao_id: uuid.optional() })
export const endInput = z.strictObject({
  id: uuid.describe('O id de listar_assinaturas'),
  confirmacao: z.literal('pode remover'),
  chave_idempotencia: key,
})

type Card = {
  id: string
  name: string
  closingDay: number | null
  dueDay?: number | null
}
type Subscription = {
  id: string
  cardId: string | null
  name: string
  amount: number
  chargeDay: number
  note: string | null
  active: boolean
  categoryId?: string | null
  startedOn?: string | null
  firstMonth?: string | null
}
type App = {
  loadFinance: () => Promise<{
    cards: Card[]
    subscriptions: Subscription[]
    dueNextMonth?: boolean
  }>
  subscriptionFirstMonth: (
    on: string,
    card: Card | null,
    nextMonth: boolean,
  ) => string
  normalizeText: (text: string) => string
  editOps: {
    addSubscription: (row: Subscription) => { run: () => Promise<void> }
  }
}
const app = rules as unknown as App

/** Every day whose charge goes to the invoice of `mes`, by the app's rule. */
function daysOf(mes: string, card: Card | null, nextMonth: boolean) {
  const start = Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5)) - 3, 1)
  return Array.from({ length: 125 }, (_, index) =>
    new Date(start + index * 86_400_000).toISOString().slice(0, 10),
  ).filter((day) => app.subscriptionFirstMonth(day, card, nextMonth) === mes)
}
const dayOf = (date: string) => Number(date.slice(8))
/** A charge on day 31 comes on the last day of a shorter month. */
const falls = (date: string, chargeDay: number) => {
  const last = new Date(
    Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0),
  ).getUTCDate()
  return dayOf(date) === Math.min(chargeDay, last)
}

const shown = (row: Subscription, cards: Card[]) => ({
  id: row.id,
  descricao: row.name,
  valor: row.amount,
  cartao_id: row.cardId,
  cartao: cards.find((card) => card.id === row.cardId)?.name ?? null,
  de_quem: 'eu',
  categoria_id: row.categoryId ?? null,
  dia_cobranca: row.chargeDay,
  /** Null: from before start dates, it counts in every month. */
  mes_inicio: row.firstMonth ?? null,
})
/** No free text in the audit. */
const snapshot = (row: Subscription) => ({
  id: row.id,
  card_id: row.cardId,
  category_id: row.categoryId ?? null,
  amount: row.amount / 100,
  charge_day: row.chargeDay,
  started_on: row.startedOn ?? null,
  first_month: row.firstMonth ?? null,
  active: row.active,
  name_hash: hash(row.name),
})

export async function createSubscription(
  sql: Tx,
  user: string,
  input: z.infer<typeof subscriptionInput>,
) {
  const { cartao_id, mes_inicio } = input
  if (input.de_quem !== 'eu')
    throw new InputError(
      'Confira o campo de_quem: no Aerarium assinatura é sempre do dono (eu). Para o Pai, lance a compra do mês.',
    )
  checkWindow(mes_inicio)
  await checkReferences(sql, user, {
    cartao_id,
    categoria_id: input.categoria_id,
  })
  // One at a time for this account: the second sees the first.
  await sql`select pg_advisory_xact_lock(hashtextextended(${'subscription:' + user},0))`

  return rules.withClient(ownerClient(sql), async () => {
    const finance = await app.loadFinance()
    const card = finance.cards.find((item) => item.id === cartao_id) ?? null
    const same = finance.subscriptions.filter(
      (item) =>
        item.active &&
        item.cardId === (cartao_id ?? null) &&
        item.amount === input.valor,
    )
    const name = app.normalizeText(input.descricao)
    const existing = same.find((item) => app.normalizeText(item.name) === name)
    if (existing)
      return {
        data: {
          ok: true,
          ja_existia: true,
          ...shown(existing, finance.cards),
          avisos: [
            'Já existe uma assinatura ativa com esta descrição, este cartão e este valor. Nada foi criado.',
          ],
        },
      }

    const days = daysOf(mes_inicio, card, finance.dueNextMonth ?? false)
    const startedOn =
      (input.dia_cobranca &&
        days.find((day) => falls(day, input.dia_cobranca!))) ||
      days[0]
    const row: Subscription = {
      id: crypto.randomUUID(),
      cardId: cartao_id ?? null,
      name: input.descricao,
      amount: input.valor,
      chargeDay: input.dia_cobranca ?? dayOf(startedOn),
      note: null,
      active: true,
      categoryId: input.categoria_id ?? null,
      startedOn,
      firstMonth: mes_inicio,
    }
    await app.editOps.addSubscription(row).run()

    const avisos: string[] = []
    if (!input.dia_cobranca)
      avisos.push(
        `Sem dia_cobranca, ficou o dia ${row.chargeDay}, o primeiro da fatura.`,
      )
    for (const item of same)
      avisos.push(
        `Já existe outra assinatura com o mesmo valor neste cartão: ${item.name}. Confira se não é a mesma.`,
      )
    let first: string | null = null
    if (cartao_id) {
      // A month counts a subscription through the card's invoice: open the
      // ones missing in months that exist, as an installment purchase does.
      await sql`insert into public.invoices(user_id,month_id,card_id)
 select ${user},id,${cartao_id} from public.months
 where user_id=${user} and ref>=${mes_inicio + '-01'}::date
 on conflict (card_id,month_id) do nothing`
      const months = await sql`select to_char(m.ref,'YYYY-MM') as mes,i.paid
 from public.invoices i join public.months m on m.id=i.month_id and m.user_id=i.user_id
 where i.user_id=${user} and i.card_id=${cartao_id} and m.ref>=${mes_inicio + '-01'}::date order by m.ref`
      const paid = months.filter((item) => item.paid).map((item) => item.mes)
      first = mes_inicio
      while (paid.includes(first)) first = after(first)
      if (paid.length)
        avisos.push(
          `Fatura já paga não muda: ${paid.join(', ')}. A assinatura não entra nela.`,
        )
      if (!months.some((item) => item.mes === first))
        avisos.push(
          `O mês ${first} ainda não existe no Aerarium. A assinatura entra na fatura assim que ele for criado.`,
        )
    } else
      avisos.push(
        'Sem cartão, ela aparece em Assinaturas, mas não entra em fatura nem no total do mês.',
      )
    return {
      data: {
        ok: true,
        ja_existia: false,
        ...shown(row, finance.cards),
        primeira_fatura: first,
        avisos,
      },
      after: snapshot(row),
    }
  })
}
const after = (mes: string) =>
  new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5)), 1))
    .toISOString()
    .slice(0, 7)

export async function listSubscriptions(
  sql: Tx,
  user: string,
  input: z.infer<typeof listInput>,
) {
  await checkReferences(sql, user, input)
  const rows =
    await sql`select s.id,s.name as descricao,(s.amount*100)::bigint as valor,s.card_id as cartao_id,c.name as cartao,
 'eu' as de_quem,s.category_id as categoria_id,s.charge_day as dia_cobranca,to_char(s.first_month,'YYYY-MM') as mes_inicio
 from public.subscriptions s left join public.cards c on c.id=s.card_id and c.user_id=s.user_id
 where s.user_id=${user} and s.active
 and (${input.cartao_id ?? null}::uuid is null or s.card_id=${input.cartao_id ?? null})
 order by s.charge_day,s.name,s.id`
  return {
    assinaturas: rows.map((row) => ({ ...row, valor: Number(row.valor) })),
  }
}

/**
 * Turned off, never deleted. A paid invoice keeps its total; an open one of a
 * month that already began would lose the charge, so that is refused.
 */
export async function endSubscription(
  sql: Tx,
  user: string,
  { id }: z.infer<typeof endInput>,
) {
  const [row] =
    await sql`select id,card_id,category_id,name,amount::float as amount,charge_day,active,
 to_char(started_on,'YYYY-MM-DD') as started_on,to_char(first_month,'YYYY-MM') as first_month
 from public.subscriptions where user_id=${user} and id=${id} and active for update`
  if (!row)
    throw new InputError(
      'Assinatura não encontrada. Confira o id em listar_assinaturas.',
    )
  const counted = await sql`select to_char(m.ref,'YYYY-MM') as mes
 from public.invoices i join public.months m on m.id=i.month_id and m.user_id=i.user_id
 where i.user_id=${user} and i.card_id=${row.card_id} and not i.paid
 and m.ref<=${rules.today()}::date
 and (${row.first_month}::text is null or to_char(m.ref,'YYYY-MM')>=${row.first_month})
 order by m.ref`
  if (counted.length)
    throw new InputError(
      `Esta assinatura já conta em fatura aberta: ${counted.map((item) => item.mes).join(', ')}. Remover tiraria o valor de lá. Se for isso mesmo, exclua em Assinaturas, no app.`,
    )
  await sql`update public.subscriptions set active=false where user_id=${user} and id=${id}`
  const { name, ...rest } = row
  const before = { ...rest, name_hash: hash(name) }
  return {
    data: {
      ok: true,
      id,
      descricao: name as string,
      valor: Math.round(row.amount * 100),
    },
    before,
    after: { ...before, active: false },
  }
}
