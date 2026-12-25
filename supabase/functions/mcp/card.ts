import { z } from 'npm:zod@4.1.12'
import * as rules from '../_shared/bankRules.gen.js'
import { hash, uuid, type Tx } from '../_shared/mcpSecurity.ts'
import { InputError } from './read.ts'

// Fixing a card's name, closing day or due day. Only the card's own row
// changes: launches, invoices, subscriptions and the link to the bank stay as
// they are, and `avisos` tells what will follow the new days from here on.

const day = z.int().min(1).max(31)
export const cardInput = z.strictObject({
  cartao_id: uuid,
  nome: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .refine((value) => !value.includes(String.fromCharCode(0)))
    .optional()
    .describe('Nome novo, até 60 letras'),
  dia_fechamento: day.optional().describe('Dia do fechamento, de 1 a 31'),
  dia_vencimento: day.optional().describe('Dia do vencimento, de 1 a 31'),
  confirmado: z.literal(true).describe('Somente após confirmação do usuário'),
  chave_idempotencia: z.string().trim().min(1).max(128).optional(),
})

type Row = {
  name: string
  closing_day: number | null
  due_day: number | null
}
const shown = (row: Row) => ({
  nome: row.name,
  fechamento: row.closing_day,
  vencimento: row.due_day,
})
/** No free text in the audit. */
const snapshot = (id: string, row: Row) => ({
  id,
  name_hash: hash(row.name),
  closing_day: row.closing_day,
  due_day: row.due_day,
})
const days = (row: Row) => ({
  closingDay: row.closing_day,
  dueDay: row.due_day,
})

export async function editCard(
  sql: Tx,
  user: string,
  input: z.infer<typeof cardInput>,
) {
  const { cartao_id: id, nome, dia_fechamento, dia_vencimento } = input
  const patch = {
    ...(nome !== undefined && { name: nome }),
    ...(dia_fechamento !== undefined && { closing_day: dia_fechamento }),
    ...(dia_vencimento !== undefined && { due_day: dia_vencimento }),
  }
  if (!Object.keys(patch).length)
    throw new InputError(
      'Informe o que editar: nome, dia_fechamento ou dia_vencimento.',
    )
  const [before] =
    await sql`select name,closing_day,due_day,auto_debit from public.cards
 where user_id=${user} and id=${id} for update`
  if (!before) throw new InputError('Cartão não encontrado.')
  const [after] = await sql`update public.cards set ${sql(patch)}
 where user_id=${user} and id=${id} returning name,closing_day,due_day`

  const closing = before.closing_day !== after.closing_day
  const due = before.due_day !== after.due_day
  const avisos: string[] = []
  if (!closing && !due && before.name === after.name)
    avisos.push('O cadastro já estava assim. Nada mudou.')
  if (closing || due)
    avisos.push(
      ...(await consequences(sql, user, id, before as Row, after as Row)),
    )
  if (due && before.auto_debit)
    avisos.push(
      'Este cartão tem débito automático: o app marca a fatura como paga no dia do vencimento, agora no dia novo.',
    )
  return {
    data: {
      ok: true,
      cartao_id: id,
      antes: shown(before as Row),
      depois: shown(after as Row),
      avisos,
    },
    before: snapshot(id, before as Row),
    after: snapshot(id, after as Row),
  }
}

/** What the new days change from here on, by the app's own rules. */
async function consequences(
  sql: Tx,
  user: string,
  id: string,
  before: Row,
  after: Row,
) {
  const [settings] =
    await sql`select coalesce((select due_next_month from public.user_settings where user_id=${user}),false) as next,
 coalesce((select bank_purchases from public.user_settings where user_id=${user}),true)
 and exists(select 1 from public.bank_accounts where user_id=${user} and card_id=${id}) as imports`
  const subscriptions =
    await sql`select to_char(started_on,'YYYY-MM-DD') as started,to_char(first_month,'YYYY-MM') as first
 from public.subscriptions where user_id=${user} and card_id=${id} and started_on is not null`
  const today = rules.today()
  const invoiceOf = (row: Row, on = today) =>
    rules.invoiceMonthForCard(on, days(row), settings.next) as string
  const avisos: string[] = []
  if (invoiceOf(before) !== invoiceOf(after))
    avisos.push(
      `Pelos dias novos, uma compra de hoje cai na fatura de ${invoiceOf(after)}. Antes caía na de ${invoiceOf(before)}.`,
    )
  if (settings.imports)
    avisos.push(
      'Este cartão importa compras do banco: na próxima sincronização, as que estão em fatura aberta podem ir para a seguinte, pelo dia novo.',
    )
  if (
    subscriptions.some((item) => invoiceOf(after, item.started) !== item.first)
  )
    avisos.push(
      'As assinaturas deste cartão continuam no mês em que começaram. Se alguém salvar o cartão pelo app, o início delas segue os dias novos.',
    )
  return avisos
}
