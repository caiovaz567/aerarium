import { z } from 'npm:zod@4.1.12'
import { hash, uuid, type Tx } from '../_shared/mcpSecurity.ts'
import {
  checkReferences,
  fromBank,
  InputError,
  month,
  originOf,
} from './read.ts'

// The bank's total of an invoice, set by hand while Pluggy is late. It is kept
// apart from the bank's (bank_total_manual) and never touches a launch.

export const totalInput = z.strictObject({
  cartao_id: uuid,
  mes: month,
  total: z
    .int()
    .min(0)
    .max(999999999999)
    .nullable()
    .describe(
      'Total da fatura no app do banco, em centavos inteiros. null desfaz o ajuste e volta ao total da Pluggy',
    ),
  motivo: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .refine((value) => !value.includes(String.fromCharCode(0)))
    .optional()
    .describe('Texto curto, como "total do app do banco, Pluggy atrasada"'),
  confirmado: z.literal(true).describe('Somente após confirmação do usuário'),
  chave_idempotencia: z.string().trim().min(1).max(128).optional(),
})

export const reais = (value: number) =>
  (value / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const inCents = (value: unknown) =>
  value === null || value === undefined ? null : Math.round(Number(value) * 100)

async function read(sql: Tx, user: string, id: string) {
  const [row] =
    await sql`select i.id,i.bank_total,i.bank_total_manual,i.bank_total_reason,${originOf(sql)} as origin,
 case when ${fromBank(sql)} then i.bank_total end as pluggy,
 t.calculated_total,t.mine,t.other_share,t.people_share,
 coalesce((select s.other_person is not null and t.month<s.other_bank_until
 from public.user_settings s where s.user_id=i.user_id),false) as splits
 from public.invoices i join public.v_invoice_totals t on t.invoice_id=i.id and t.user_id=i.user_id
 where i.user_id=${user} and i.id=${id}`
  return row
}
type Row = Awaited<ReturnType<typeof read>>
const current = (row: Row) =>
  inCents(row.bank_total_manual ?? row.bank_total ?? null)
/** No free text in the audit. */
const snapshot = (row: Row) => ({
  id: row.id,
  bank_total: row.bank_total,
  bank_total_manual: row.bank_total_manual,
  origin: row.origin,
  reason_hash: row.bank_total_reason ? hash(row.bank_total_reason) : undefined,
})

export async function adjustTotal(
  sql: Tx,
  user: string,
  input: z.infer<typeof totalInput>,
) {
  const { cartao_id, mes, total, motivo } = input
  const monthId = await checkReferences(sql, user, input)
  const [invoice] =
    await sql`select i.id,c.name,(select max(a.credit_limit) from public.bank_accounts a
 where a.user_id=i.user_id and a.card_id=i.card_id) as credit_limit
 from public.invoices i join public.cards c on c.id=i.card_id and c.user_id=i.user_id
 where i.user_id=${user} and i.month_id=${monthId} and i.card_id=${cartao_id} for update of i`
  if (!invoice)
    throw new InputError('Este cartão ainda não tem fatura nesse mês.')
  const before = await read(sql, user, invoice.id)
  if (total === null && before.bank_total_manual === null)
    throw new InputError('Esta fatura não tem ajuste para desfazer.')
  if (total === null && motivo)
    throw new InputError('Para desfazer o ajuste, não mande motivo.')
  const limit = inCents(invoice.credit_limit)
  if (total !== null && limit && total > limit)
    throw new InputError(
      `Total acima do limite do cartão (${reais(limit)}). Confira o valor: ele vai em centavos.`,
    )

  // The same as Pluggy's: there is nothing to adjust.
  const same =
    before.bank_total !== null && total === inCents(before.bank_total)
  const manual = total === null || same ? null : total
  await sql`update public.invoices set bank_total_manual=${manual}::numeric/100,
 bank_total_reason=${manual === null ? null : (motivo ?? null)}
 where user_id=${user} and id=${invoice.id}`
  const after = await read(sql, user, invoice.id)

  const avisos: string[] = []
  const now = current(after)
  const launched = inCents(after.calculated_total)!
  if (same)
    avisos.push('Este já é o total que está no Aerarium. Nenhum ajuste ficou.')
  if (now === null)
    avisos.push('O banco ainda não mandou o total desta fatura.')
  else if (launched > now)
    avisos.push(`O lançado passa do total em ${reais(launched - now)}.`)
  if (!after.splits)
    avisos.push('Nesta fatura o total do banco não muda a divisão com o Pai.')
  return {
    data: {
      ok: true,
      cartao_id,
      cartao: invoice.name as string,
      mes,
      total_anterior: current(before),
      origem_anterior: before.origin as string | null,
      total_novo: now,
      origem_total: after.origin as string | null,
      total_pluggy: inCents(after.pluggy),
      divisao: {
        eu: inCents(after.mine),
        pai: inCents(after.other_share),
        outras_pessoas: inCents(after.people_share),
      },
      avisos,
    },
    before: snapshot(before),
    after: snapshot(after),
  }
}
