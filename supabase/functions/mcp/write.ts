import { z } from 'npm:zod@4.1.12'
import * as rules from '../_shared/bankRules.gen.js'
import { dateProblem } from '../_shared/entryDate.ts'
import { hash, uuid, type Tx } from '../_shared/mcpSecurity.ts'
import { ensureMonth } from './month.ts'
import { checkReferences, InputError, month, summary } from './read.ts'

const common = {
  mes: month,
  chave_idempotencia: z.string().trim().min(1).max(128).optional(),
}
const confirmed = {
  ...common,
  confirmado: z.literal(true).describe('Somente após confirmação do usuário'),
}
const tipo = z.enum(['compra', 'conta', 'entrada', 'repasse'])
// A whole installment purchase: `mes` is any month it has an installment in.
const tipoOuParcelado = z.enum([...tipo.options, 'parcelado'])
export const valor = z
  .int()
  .positive()
  .max(999999999999)
  .describe('Valor positivo em centavos inteiros')
export const descricao = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((value) => !value.includes(String.fromCharCode(0)))
export const de_quem = z.enum(['eu', 'pai'])
const categoria_id = uuid.nullable().optional()
// Checked by `checkDate`, which says what is wrong with it.
const data = z
  .string()
  .meta({ format: 'date' })
  .describe(
    'Dia da compra ou conta em AAAA-MM-DD. Não muda o mês nem a fatura: quem manda é mes',
  )
  .optional()
export const create = z.strictObject({
  ...confirmed,
  tipo,
  valor,
  descricao,
  cartao_id: uuid.optional(),
  categoria_id,
  de_quem,
  data,
  criar_mes_se_nao_existir: z
    .boolean()
    .default(false)
    .describe('Cria o mês, e os que faltarem até ele, se ainda não existir'),
})
export const edit = z.strictObject({
  ...confirmed,
  id: uuid,
  tipo: tipoOuParcelado,
  valor: valor.optional(),
  descricao: descricao.optional(),
  categoria_id,
  de_quem: de_quem.optional(),
  data,
})
export const remove = z.strictObject({
  ...common,
  id: uuid,
  tipo: tipoOuParcelado,
  confirmacao: z.literal('pode remover'),
})
export const pay = z.strictObject({
  ...confirmed,
  id: uuid,
  tipo: z.enum(['fatura', 'conta']),
})

type Row = Record<string, unknown>

const today = () => rules.today() as string
/** The day in São Paulo of an instant the database gave. */
const dayOf = (at: unknown) =>
  at instanceof Date
    ? at.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
    : null

/** Only purchases and bills keep a day; incomes only have their month. */
function checkDate(tipo: string, value: string | undefined) {
  if (value === undefined) return
  if (tipo !== 'compra' && tipo !== 'conta')
    throw new InputError(
      'Só compra e conta têm data. Entrada, repasse e parcelado têm só o mês.',
    )
  const problem = dateProblem(value, today())
  if (problem) throw new InputError(problem)
}
/** A bill keeps an instant, not a day: noon stands for a day with no time. */
const noon = (day: string) => new Date(day + 'T12:00:00-03:00')
function snapshot(row?: Row) {
  if (!row) return null
  // Never persist free text, notes or bank identifiers in the audit trail.
  return {
    id: row.id,
    month_id: row.month_id,
    invoice_id: row.invoice_id,
    card_id: row.card_id,
    category_id: row.category_id,
    amount: row.amount,
    closed_total: row.closed_total,
    paid: row.paid,
    paid_on: row.paid_on,
    for_other: row.for_other,
    spent_on: row.spent_on,
    occurred_at: row.occurred_at,
    kind: row.kind,
    installment_amount: row.installment_amount,
    final_adjustment: row.final_adjustment,
    total_installments: row.total_installments,
    first_month: row.first_month,
    removed_at: row.removed_at,
    description_hash:
      typeof row.description === 'string' ? hash(row.description) : undefined,
    note_hash: typeof row.note === 'string' ? hash(row.note) : undefined,
  }
}
function receipt(tipo: string, after: Row, before?: Row) {
  return {
    data: { id: after.id as string, tipo, ok: true },
    before: snapshot(before),
    after: snapshot(after),
  }
}
export async function father(sql: Tx, user: string) {
  const [row] =
    await sql`select other_person from public.user_settings where user_id=${user} and other_person is not null for share`
  if (!row) throw new InputError('O perfil do Pai não está ativo.')
}

/** As Lançar: a card fed by the bank takes nothing by hand. */
export async function refuseBankCard(sql: Tx, user: string, card: string) {
  const [fed] =
    await sql`select 1 from public.bank_accounts a where a.user_id=${user} and a.card_id=${card}
    and coalesce((select bank_purchases from public.user_settings where user_id=${user}),true)`
  if (fed) throw new InputError('Este cartão já importa as compras do banco.')
}

export async function insertEntry(
  sql: Tx,
  user: string,
  input: z.infer<typeof create>,
) {
  checkDate(input.tipo, input.data)
  // In the same transaction: a launch that fails leaves no month behind.
  const { criados } = input.criar_mes_se_nao_existir
    ? await ensureMonth(sql, user, input.mes)
    : { criados: [] }
  const monthId = await checkReferences(sql, user, input)
  const { tipo, valor, descricao, cartao_id, categoria_id, de_quem } = input
  const isFather = de_quem === 'pai'
  if ((tipo === 'compra') !== Boolean(cartao_id))
    throw new InputError(
      'Informe cartão somente para compras. Para pagar uma fatura use marcar_como_pago.',
    )
  if (isFather) await father(sql, user)
  if (tipo !== 'compra' && isFather !== (tipo === 'repasse'))
    throw new InputError(
      'Use pai para compras dele ou repasse e eu para conta ou entrada.',
    )
  const amount = sql`${valor}::numeric/100`
  // Today keeps the time of the launch; another day has no known time.
  const day = input.data === today() ? undefined : input.data
  let row
  if (tipo === 'compra') {
    await refuseBankCard(sql, user, cartao_id!)
    await sql`insert into public.invoices(user_id,month_id,card_id) values(${user},${monthId},${cartao_id!})
    on conflict (card_id,month_id) do nothing`
    const [invoice] =
      await sql`select id from public.invoices where user_id=${user} and month_id=${monthId} and card_id=${cartao_id!} and not paid for update`
    if (!invoice) throw new InputError('Fatura indisponível ou já paga.')
    ;[row] =
      await sql`insert into public.invoice_expenses(user_id,invoice_id,description,amount,category_id,for_other,spent_on,occurred_at)
    values(${user},${invoice.id},${descricao},${amount},${categoria_id ?? null},${isFather},
    ${day ?? today()}::date,${day ? null : sql`now()`}) returning *`
  } else if (tipo === 'conta') {
    ;[row] =
      await sql`insert into public.bills(user_id,month_id,description,amount,category_id,occurred_at,sort_order)
    select ${user},${monthId},${descricao},${amount},${categoria_id ?? null},${day ? noon(day) : sql`now()`},coalesce(max(sort_order),-1)+1
    from public.bills where user_id=${user} and month_id=${monthId} returning *`
  } else {
    if (categoria_id) throw new InputError('Categoria só vale para saídas.')
    if (tipo === 'repasse') {
      await sql`select id from public.months where id=${monthId} and user_id=${user} for update`
      const balance = await summary(sql, user, input)
      if (valor > balance.pai_deve)
        throw new InputError('O repasse supera a dívida do mês.')
    }
    ;[row] =
      await sql`insert into public.incomes(user_id,month_id,description,amount,kind,sort_order)
    select ${user},${monthId},${descricao},${amount},${tipo === 'repasse' ? 'from_other' : 'normal'},coalesce(max(sort_order),-1)+1
    from public.incomes where user_id=${user} and month_id=${monthId} returning *`
  }
  const done = receipt(tipo, row)
  if (!input.criar_mes_se_nao_existir) return done
  return {
    ...done,
    data: { ...done.data, meses_criados: criados },
    after: { ...done.after, meses_criados: criados },
  }
}

/**
 * An installment purchase, all of it. Once an installment is paid, removing it
 * or changing whose it is would change months already closed; and one linked to
 * the bank would clash with its next installment. Those stay for the app.
 */
async function changePlan(
  sql: Tx,
  user: string,
  input: z.infer<typeof edit> | z.infer<typeof remove>,
  action: 'edit' | 'remove',
) {
  const { id, mes } = input
  if ('data' in input) checkDate('parcelado', input.data)
  const [before] = await sql`select * from public.installment_plans
 where id=${id} and user_id=${user} and person_id is null for update`
  const [schedule] = await sql`select count(*)::int as count,
 (count(*) filter (where paid))::int as paid,(sum(amount)*100)::bigint as cents,
 coalesce(bool_or(month=${mes + '-01'}::date),false) as here
 from public.v_installment_schedule where user_id=${user} and plan_id=${id}`
  if (!before || !schedule.here)
    throw new InputError(
      'Parcelado indisponível. Confira o id e informe um mês em que ele tem parcela.',
    )
  let patch: Row
  if (action === 'remove') {
    if (schedule.paid)
      throw new InputError(
        'Este parcelado já tem parcela paga, e remover mudaria meses fechados. Remova pelo app.',
      )
    if (before.external_key)
      throw new InputError(
        'Este parcelado está ligado ao banco. Remova pelo app.',
      )
    patch = { removed_at: new Date() }
  } else {
    const changes = input as z.infer<typeof edit>
    if (changes.valor)
      throw new InputError(
        'Para mudar valor, parcelas, cartão ou mês, remova o parcelado e crie de novo.',
      )
    if (changes.de_quem && schedule.paid)
      throw new InputError(
        'Este parcelado já tem parcela paga, e trocar de pessoa mudaria meses fechados. Troque pelo app.',
      )
    if (changes.de_quem === 'pai') await father(sql, user)
    await checkReferences(sql, user, { categoria_id: changes.categoria_id })
    patch = {
      ...(changes.descricao && { description: changes.descricao }),
      ...(changes.categoria_id !== undefined && {
        category_id: changes.categoria_id,
      }),
      ...(changes.de_quem && { for_other: changes.de_quem === 'pai' }),
    }
    if (!Object.keys(patch).length)
      throw new InputError('Informe o que editar.')
  }
  await sql`select set_config('aerarium.removing',${action === 'remove' ? id : ''},true)`
  const [after] = await sql`update public.installment_plans set ${sql(patch)}
 where user_id=${user} and id=${id} returning *`
  await sql`select set_config('aerarium.removing','',true)`
  const done = receipt('parcelado', after, before)
  return {
    ...done,
    data: {
      ...done.data,
      numero_parcelas: schedule.count as number,
      valor_total: Number(schedule.cents),
    },
  }
}

/** The new day. The time is only known, and kept, when the day is the same. */
function datePatch(tipo: string, day: string, before: Row) {
  const same = dayOf(before.occurred_at) === day
  if (tipo === 'conta')
    return { occurred_at: same ? before.occurred_at : noon(day) }
  return { spent_on: day, ...(!same && { occurred_at: null }) }
}

export async function changeEntry(
  sql: Tx,
  user: string,
  input: z.infer<typeof edit> | z.infer<typeof remove> | z.infer<typeof pay>,
  action: 'edit' | 'remove' | 'pay',
) {
  const { tipo, id } = input
  if (tipo === 'parcelado')
    return changePlan(
      sql,
      user,
      input as z.infer<typeof edit>,
      action as 'edit' | 'remove',
    )
  const monthId = await checkReferences(sql, user, input)
  // Identifiers are selected from this fixed mapping, never from client strings.
  const table = sql(
    {
      compra: 'public.invoice_expenses',
      conta: 'public.bills',
      fatura: 'public.invoices',
      entrada: 'public.incomes',
      repasse: 'public.incomes',
    }[tipo],
  )
  const [before] =
    tipo === 'compra'
      ? await sql`select e.* from public.invoice_expenses e join public.invoices i on i.user_id=e.user_id and i.id=e.invoice_id
 where e.user_id=${user} and e.id=${id} and i.month_id=${monthId} and not i.paid
 and e.person_id is null for update of e,i`
      : await sql`select * from ${table} where id=${id} and user_id=${user} and month_id=${monthId} for update`
  if (
    !before ||
    (tipo === 'entrada' && before.kind !== 'normal') ||
    (tipo === 'repasse' && (before.kind !== 'from_other' || before.person_id))
  )
    throw new InputError(
      'Lançamento indisponível. Confira o tipo, o mês e se a fatura está aberta.',
    )
  const where = sql`where user_id=${user} and id=${id} returning *`
  let after
  if (action === 'remove') {
    await sql`select set_config('aerarium.removing',${before.id},true)`
    ;[after] = await sql`update ${table} set removed_at=now() ${where}`
    await sql`select set_config('aerarium.removing','',true)`
  } else if (action === 'pay') {
    if (tipo !== 'fatura' && tipo !== 'conta')
      throw new InputError('Informe o que editar.')
    ;[after] = await sql`update ${table} set paid=true ${where}`
  } else {
    const changes = input as z.infer<typeof edit>
    checkDate(tipo, changes.data)
    // The app moves a bank purchase to another invoice by its day.
    if (changes.data && before.external_id)
      throw new InputError('Esta compra veio do banco, com a data dele.')
    if (changes.de_quem && tipo !== 'compra')
      throw new InputError('Só compras podem trocar de pessoa.')
    if (changes.de_quem === 'pai') await father(sql, user)
    if (
      changes.categoria_id !== undefined &&
      tipo !== 'compra' &&
      tipo !== 'conta'
    )
      throw new InputError('Categoria só vale para saídas.')
    if (tipo === 'repasse' && changes.valor)
      throw new InputError('Ajuste o valor do repasse no app.')
    const patch = {
      ...(changes.descricao &&
        (before.external_id
          ? { note: changes.descricao }
          : { description: changes.descricao })),
      ...(changes.valor && {
        amount:
          (BigInt(changes.valor) / 100n).toString() +
          '.' +
          String(changes.valor % 100).padStart(2, '0'),
      }),
      ...(changes.categoria_id !== undefined && {
        category_id: changes.categoria_id,
      }),
      ...(changes.de_quem && { for_other: changes.de_quem === 'pai' }),
      ...(changes.data && datePatch(tipo, changes.data, before)),
    }
    if (!Object.keys(patch).length)
      throw new InputError('Informe o que editar.')
    ;[after] = await sql`update ${table} set ${sql(patch)} ${where}`
  }
  return receipt(tipo, after, before)
}
