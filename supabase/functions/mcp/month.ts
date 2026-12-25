import { z } from 'npm:zod@4.1.12'
import * as rules from '../_shared/bankRules.gen.js'
import type { Tx } from '../_shared/mcpSecurity.ts'
import { ownerClient } from '../_shared/ownerClient.ts'
import { InputError, month } from './read.ts'

// Creating a month, with the app's own code (../_shared/bankRules.gen.js):
// the same as "Criar" in Meses, or as a launch in a month ahead.

export const monthInput = z.strictObject({
  mes: month,
  confirmado: z.literal(true).describe('Somente após confirmação do usuário'),
  chave_idempotencia: z.string().trim().min(1).max(128).optional(),
})

const AHEAD = 24
const BACK = 12

const indexOf = (value: string) =>
  Number(value.slice(0, 4)) * 12 + Number(value.slice(5, 7)) - 1
const monthAt = (index: number) =>
  `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`

/** From a year back to two years ahead. */
export function checkWindow(mes: string) {
  const now = indexOf((rules.today() as string).slice(0, 7))
  if (indexOf(mes) > now + AHEAD || indexOf(mes) < now - BACK)
    throw new InputError(
      `Mês fora da janela permitida: de ${monthAt(now - BACK)} a ${monthAt(now + AHEAD)}.`,
    )
}

type Snapshot = { entry: { ref: string } }
type App = {
  loadFinance: () => Promise<{ months: { ref: string }[] }>
  monthsUntil: (finance: unknown, target: string) => Snapshot[]
  buildNewMonth: (
    finance: unknown,
    target: string,
    previous: string | null,
    options: { copy: boolean; carryover: boolean },
  ) => Snapshot
  createMonths: (list: Snapshot[]) => { op: { run: () => Promise<void> } }
}
const app = rules as unknown as App

/**
 * Makes sure the month exists. Past the last one, every month in between comes
 * too: the app never leaves a gap, since each copies the one before it.
 */
export async function ensureMonth(sql: Tx, user: string, mes: string) {
  // One at a time for this account; the second finds it done.
  await sql`select pg_advisory_xact_lock(hashtextextended(${'month:' + user},0))`
  const [existing] =
    await sql`select 1 from public.months where user_id=${user} and ref=${mes + '-01'}::date`
  if (existing) return { criados: [] as string[], copiado_de: null }

  checkWindow(mes)
  return rules.withClient(ownerClient(sql), async () => {
    const finance = await app.loadFinance()
    const refs = finance.months.map((item) => item.ref)
    const last = refs.at(-1)
    const before = monthAt(indexOf(mes) - 1)
    const previous = refs.includes(before) ? before : null
    const list =
      last && mes > last
        ? app.monthsUntil(finance, mes)
        : // Before the last one: copied from its previous month or, without
          // it, like the very first month of an account.
          [
            app.buildNewMonth(finance, mes, previous, {
              copy: previous !== null,
              carryover: previous !== null,
            }),
          ]
    await app.createMonths(list).op.run()
    return {
      criados: list.map((item) => item.entry.ref),
      copiado_de: last && mes > last ? last : previous,
    }
  }) as Promise<{ criados: string[]; copiado_de: string | null }>
}

export async function createMonth(
  sql: Tx,
  user: string,
  { mes }: z.infer<typeof monthInput>,
) {
  const done = await ensureMonth(sql, user, mes)
  return {
    data: {
      mes,
      situacao: done.criados.length ? 'criado_agora' : 'ja_existia',
      meses_criados: done.criados,
      copiado_de: done.copiado_de,
    },
    after: { mes, meses_criados: done.criados },
  }
}
