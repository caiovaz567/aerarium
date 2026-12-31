import { z } from 'npm:zod@4.1.12'
import { uuid, type Tx } from '../_shared/mcpSecurity.ts'

export class InputError extends Error {}
// postgres.js returns bigint as a string. Refuse an inexact JSON integer.
function integerCents(raw: string) {
  const value = Number(raw)
  if (!Number.isSafeInteger(value))
    throw new InputError('Total fora do intervalo seguro.')
  return value
}
export const month = z
  .string()
  .regex(/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/)
  .describe('Mês do Aerarium em AAAA-MM')
export const period = z.strictObject({ mes: month })
export const filters = z.strictObject({
  mes: month.optional(),
  cartao_id: uuid.optional(),
  categoria_id: uuid.optional(),
  de_quem: z.enum(['eu', 'pai', 'outra_pessoa']).optional(),
  pagina: z.int().min(1).max(1000000).default(1),
  limite: z.int().min(1).max(100).default(30),
})

export async function catalogs(sql: Tx, user: string) {
  const cartoes =
    await sql`select c.id,c.name as nome,c.closing_day as fechamento,c.due_day as vencimento,
 not exists(select 1 from public.bank_accounts a where a.user_id=c.user_id and a.card_id=c.id and
 coalesce((select bank_purchases from public.user_settings where user_id=c.user_id),true)) as aceita_compra_manual
 from public.cards c where c.user_id=${user} order by c.sort_order,c.id`
  const contas =
    await sql`select id,name as nome,card_id as cartao_id from public.bank_accounts where user_id=${user} order by name,id`
  const categorias =
    await sql`select id,name as nome from public.categories where user_id=${user} order by sort_order,id`
  const months =
    await sql`select to_char(ref,'YYYY-MM') as mes from public.months where user_id=${user} order by ref desc`
  const [settings] =
    await sql`select other_person is not null as enabled from public.user_settings where user_id=${user}`
  return {
    cartoes,
    contas,
    categorias,
    meses: months.map((m) => m.mes),
    pai_ativo: settings?.enabled ?? false,
  }
}

export async function checkReferences(
  sql: Tx,
  user: string,
  input: { mes?: string; cartao_id?: string; categoria_id?: string | null },
) {
  const [row] = await sql`select
 (select id from public.months where ref=${input.mes ? input.mes + '-01' : null}::date and user_id=${user}) as month,
 exists(select 1 from public.cards where id=${input.cartao_id ?? null} and user_id=${user}) as card,
 exists(select 1 from public.categories where id=${input.categoria_id ?? null} and user_id=${user}) as category`
  if (input.mes && !row.month)
    throw new InputError('Mês não cadastrado. Consulte cadastros.')
  if (input.cartao_id && !row.card)
    throw new InputError('Cartão não encontrado.')
  if (input.categoria_id && !row.category)
    throw new InputError('Categoria não encontrada.')
  return row.month as string | null
}

export async function summary(
  sql: Tx,
  user: string,
  { mes }: z.infer<typeof period>,
) {
  // Same as monthBalance: include loose installments, deduct only the father's repayments.
  const [row] =
    await sql`select (s.incomes*100)::bigint as entradas,(s.outflows*100)::bigint as saidas,
 (s.available*100)::bigint as disponivel,(s.unpaid*100)::bigint as falta_pagar,
 (100*greatest(0,
 coalesce((select sum(other_share) from public.v_invoice_totals where user_id=s.user_id and month_id=s.month_id),0)
 +coalesce((select sum(amount) from public.v_installment_schedule where user_id=s.user_id and month=s.ref and card_id is null and for_other),0)
 -coalesce((select sum(amount) from public.incomes where user_id=s.user_id and month_id=s.month_id and kind='from_other' and person_id is null),0)
 ))::bigint as pai_deve
 from public.v_month_summary s where s.user_id=${user} and s.ref=${mes + '-01'}::date`
  if (!row) throw new InputError('Mês não cadastrado. Consulte cadastros.')
  return {
    mes,
    entradas: integerCents(row.entradas),
    saidas: integerCents(row.saidas),
    disponivel: integerCents(row.disponivel),
    falta_pagar: integerCents(row.falta_pagar),
    pai_deve: integerCents(row.pai_deve),
  }
}

/** Whether the bank sent this invoice's (i) total; else it was typed in the app. */
export const fromBank = (sql: Tx) =>
  sql`exists(select 1 from public.bank_records r where r.user_id=i.user_id and r.kind='bill' and r.ref_id=i.id)`
/** Where the bank's total that counts came from. */
export const originOf = (sql: Tx) =>
  sql`case when i.bank_total_manual is not null then 'manual' when i.bank_total is null then null
 when ${fromBank(sql)} then 'pluggy' else 'manual' end`

export async function invoices(
  sql: Tx,
  user: string,
  input: z.infer<typeof period>,
) {
  const id = await checkReferences(sql, user, input)
  const faturas =
    await sql`select t.invoice_id as id,t.card_id as cartao_id,t.paid as paga,
 ((t.mine+t.other_share+t.people_share)*100)::bigint as total,(t.mine*100)::bigint as meu,
 (t.other_share*100)::bigint as pai,(t.people_share*100)::bigint as outras_pessoas,
 (coalesce(i.bank_total_manual,i.bank_total)*100)::bigint as total_banco,${originOf(sql)} as origem_total
 from public.v_invoice_totals t join public.invoices i on i.id=t.invoice_id and i.user_id=t.user_id
 where t.user_id=${user} and t.month_id=${id} order by t.card_id`
  return {
    mes: input.mes,
    faturas: faturas.map((row) => ({
      ...row,
      total: integerCents(row.total),
      meu: integerCents(row.meu),
      pai: integerCents(row.pai),
      outras_pessoas: integerCents(row.outras_pessoas),
      total_banco:
        row.total_banco === null ? null : integerCents(row.total_banco),
    })),
  }
}

export async function entries(
  sql: Tx,
  user: string,
  input: z.infer<typeof filters>,
) {
  const monthId = await checkReferences(sql, user, input)
  const { limite, pagina } = input
  const rows = await sql`with schedule as (
 select s.*,(count(*) filter (where not s.paid) over (partition by s.plan_id))::int as unpaid,
 sum(s.amount) filter (where not s.paid) over (partition by s.plan_id) as owed
 from public.v_installment_schedule s where s.user_id=${user}
 ), entries as (
 select e.id,'compra' as tipo,i.month_id,i.card_id,e.category_id,e.description,e.amount,i.paid,
 case when e.person_id is not null then 'outra_pessoa' when e.for_other then 'pai' else 'eu' end as who,
 e.created_at,e.spent_on as day,e.external_id is not null as imported,e.note,
 null::int as number,null::int as total,null::int as unpaid,null::numeric as owed
 from public.invoice_expenses e join public.invoices i on i.id=e.invoice_id and i.user_id=e.user_id
 where e.user_id=${user}
 union all
 select id,'conta',month_id,null,category_id,description,amount,paid,
 case when person_id is not null then 'outra_pessoa' when for_other then 'pai' else 'eu' end,created_at,(occurred_at at time zone 'America/Sao_Paulo')::date,false,null,null,null,null,null
 from public.bills where user_id=${user}
 union all
 select n.id,case n.kind when 'from_other' then 'repasse' when 'carryover' then 'sobra' else 'entrada' end,
 n.month_id,i.card_id,null,n.description,n.amount,null,
 case when n.person_id is not null then 'outra_pessoa' when n.kind='from_other' then 'pai' else 'eu' end,n.created_at,null,false,null,null,null,null,null
 from public.incomes n left join public.invoices i on i.id=n.invoice_id and i.user_id=n.user_id where n.user_id=${user}
 union all
 select p.id,'parcela',m.id,p.card_id,p.category_id,p.description,s.amount,s.paid,
 case when p.person_id is not null then 'outra_pessoa' when p.for_other then 'pai' else 'eu' end,
 p.created_at,null,p.external_key is not null,p.note,s.number,s.total_installments,s.unpaid,s.owed
 from schedule s join public.installment_plans p on p.id=s.plan_id and p.user_id=${user}
 join public.months m on m.ref=s.month and m.user_id=${user}
 )
 select e.id,e.tipo,to_char(m.ref,'YYYY-MM') as mes,to_char(e.day,'YYYY-MM-DD') as data,e.card_id as cartao_id,e.category_id as categoria_id,
 e.description as descricao,e.note as observacao,(e.amount*100)::bigint as valor,e.paid as pago,e.who as de_quem,e.imported as importado,
 e.number,e.total,e.unpaid,(e.owed*100)::bigint as owed
 from entries e join public.months m on m.id=e.month_id and m.user_id=${user}
 where (${monthId}::uuid is null or e.month_id=${monthId})
 and (${input.cartao_id ?? null}::uuid is null or e.card_id=${input.cartao_id ?? null})
 and (${input.categoria_id ?? null}::uuid is null or e.category_id=${input.categoria_id ?? null})
 and (${input.de_quem ?? null}::text is null or e.who=${input.de_quem ?? null})
 order by m.ref desc,coalesce(e.day,(e.created_at at time zone 'America/Sao_Paulo')::date) desc,e.created_at desc,e.tipo,e.id limit ${limite + 1} offset ${(pagina - 1) * limite}`
  return {
    lancamentos: rows
      .slice(0, limite)
      .map(({ number, total, unpaid, owed, ...row }) => ({
        ...row,
        valor: integerCents(row.valor),
        parcela: number && {
          atual: number,
          total,
          nao_pagas: unpaid,
          valor_nao_pago: integerCents(owed ?? '0'),
        },
      })),
    proxima_pagina: rows.length > limite ? pagina + 1 : null,
  }
}
