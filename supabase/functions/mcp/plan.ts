import { z } from 'npm:zod@4.1.12'
import * as rules from '../_shared/bankRules.gen.js'
import { hash, uuid, type Tx } from '../_shared/mcpSecurity.ts'
import { ownerClient } from '../_shared/ownerClient.ts'
import { checkWindow } from './month.ts'
import { checkReferences, InputError, month } from './read.ts'
import {
  changeEntry,
  de_quem,
  descricao,
  father,
  refuseBankCard,
  valor,
} from './write.ts'

// A purchase in installments: one row, as Lançar saves it (buildLaunch, in
// ../_shared/bankRules.gen.js). The months show their installment by
// themselves, also the ones that do not exist yet.

const purchase = {
  descricao,
  cartao_id: uuid,
  de_quem,
  categoria_id: uuid.nullable().optional(),
  mes_primeira_parcela: month.describe(
    'Fatura da primeira parcela, em AAAA-MM. Não precisa existir',
  ),
  numero_parcelas: z.int().min(2).max(48),
  valor_parcela: valor.optional().describe('Valor de cada parcela em centavos'),
  valor_total: valor.optional().describe('Valor da compra toda em centavos'),
  chave_idempotencia: z.string().trim().min(1).max(128).optional(),
}
export const planInput = z.strictObject({
  ...purchase,
  confirmado: z.literal(true).describe('Somente após confirmação do usuário'),
})
export const convertInput = z.strictObject({
  ...purchase,
  id: uuid.describe('O lançamento que vira parcelado'),
  tipo: z.enum(['compra', 'conta']).default('compra'),
  mes: month.describe('Mês do lançamento atual, em AAAA-MM'),
  confirmacao: z.literal('pode remover'),
  confirmado: z.literal(true).optional(),
})

/** The whole purchase, from one value or from both when they agree. */
function totalOf(input: {
  numero_parcelas: number
  valor_parcela?: number
  valor_total?: number
}) {
  const { numero_parcelas: count, valor_parcela, valor_total } = input
  if (valor_total === undefined && valor_parcela === undefined)
    throw new InputError('Informe valor_parcela ou valor_total.')
  const total = valor_total ?? valor_parcela! * count
  // The split leaves at most a cent per installment.
  if (
    valor_parcela !== undefined &&
    Math.abs(valor_parcela * count - total) >= count
  )
    throw new InputError(
      `Os valores não batem: ${count} parcelas de ${valor_parcela} dão ${valor_parcela * count}, e valor_total é ${total}.`,
    )
  if (total < count)
    throw new InputError('Cada parcela precisa ter pelo menos um centavo.')
  if (total > 999_999_999_999)
    throw new InputError('Confira o campo valor_total.')
  return total
}

type App = {
  loadFinance: () => Promise<{ cards: { id: string; name: string }[] }>
  buildLaunch: (
    finance: unknown,
    input: Record<string, unknown>,
    newId: () => string,
  ) => { op: { run: () => Promise<void> } }
}
const app = rules as unknown as App

async function insertPlan(
  sql: Tx,
  user: string,
  input: z.infer<typeof planInput> | z.infer<typeof convertInput>,
) {
  const { numero_parcelas: count, mes_primeira_parcela: first } = input
  const total = totalOf(input)
  checkWindow(first)
  await checkReferences(sql, user, {
    cartao_id: input.cartao_id,
    categoria_id: input.categoria_id,
  })
  await refuseBankCard(sql, user, input.cartao_id)
  if (input.de_quem === 'pai') await father(sql, user)

  // A paid invoice keeps the total it was paid with: an installment put in it
  // later would never be counted nor paid.
  const [paid] = await sql`select to_char(m.ref,'YYYY-MM') as mes
 from public.invoices i join public.months m on m.id=i.month_id and m.user_id=i.user_id
 where i.user_id=${user} and i.card_id=${input.cartao_id} and i.paid
 and m.ref>=${first + '-01'}::date and m.ref<${first + '-01'}::date+make_interval(months=>${count}::int)
 order by m.ref desc limit 1`
  if (paid)
    throw new InputError(
      `A fatura de ${paid.mes} deste cartão já está paga. Comece no mês seguinte, só com as parcelas que faltam.`,
    )

  const id = crypto.randomUUID()
  const card = await rules.withClient(ownerClient(sql), async () => {
    const finance = await app.loadFinance()
    await app
      .buildLaunch(
        finance,
        {
          kind: 'parcelado',
          amount: total,
          installments: count,
          description: input.descricao,
          where: input.cartao_id,
          paid: false,
          month: first,
          today: rules.today(),
          categoryId: input.categoria_id ?? null,
          forOther: input.de_quem === 'pai',
        },
        () => id,
      )
      .op.run()
    return finance.cards.find((item) => item.id === input.cartao_id)!.name
  })
  // A month counts a card's installments through its invoice: open the ones
  // missing in months that exist, as a purchase does.
  await sql`insert into public.invoices(user_id,month_id,card_id)
 select ${user},m.id,${input.cartao_id} from public.months m
 where m.user_id=${user} and m.ref>=${first + '-01'}::date
 and m.ref<${first + '-01'}::date+make_interval(months=>${count}::int)
 on conflict (card_id,month_id) do nothing`

  const rows =
    await sql`select to_char(month,'YYYY-MM') as mes,(amount*100)::bigint as cents
 from public.v_installment_schedule where user_id=${user} and plan_id=${id} order by number`
  const data = {
    id,
    tipo: 'parcelado',
    descricao: input.descricao,
    cartao_id: input.cartao_id,
    cartao: card as string,
    de_quem: input.de_quem,
    numero_parcelas: rows.length,
    valor_parcela: Number(rows[0].cents),
    // It takes the cents left over by the division.
    valor_ultima_parcela: Number(rows.at(-1)!.cents),
    valor_total: rows.reduce((sum, row) => sum + Number(row.cents), 0),
    primeira_parcela: rows[0].mes as string,
    ultima_parcela: rows.at(-1)!.mes as string,
    ok: true,
  }
  return {
    data,
    // No free text in the audit.
    after: {
      ...data,
      descricao: undefined,
      cartao: undefined,
      description_hash: hash(input.descricao),
      category_id: input.categoria_id ?? null,
    },
  }
}

export const createPlan = (
  sql: Tx,
  user: string,
  input: z.infer<typeof planInput>,
) => insertPlan(sql, user, input)

/**
 * A purchase launched whole that was in installments. The launch goes and the
 * plan comes in one transaction: never both, never none.
 */
export async function convertToPlan(
  sql: Tx,
  user: string,
  input: z.infer<typeof convertInput>,
) {
  const { id, tipo, mes } = input
  const removed = await changeEntry(
    sql,
    user,
    { id, tipo, mes, confirmacao: 'pode remover' },
    'remove',
  )
  const before = removed.before!
  const plan = await insertPlan(sql, user, {
    ...input,
    categoria_id:
      input.categoria_id === undefined
        ? (before.category_id as string | null)
        : input.categoria_id,
  })
  return {
    data: {
      ...plan.data,
      removido: {
        id,
        tipo,
        mes,
        valor: Math.round(Number(before.amount) * 100),
      },
    },
    before,
    after: { ...plan.after, removido: removed.after },
  }
}
