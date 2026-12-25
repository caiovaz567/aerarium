import type { Tx } from './mcpSecurity.ts'

// The few calls of the Supabase client that the app's loading and import code
// makes, on the transaction of an MCP request: same rows (RLS, as the owner)
// and the same JSON as the Data API, but everything saved or nothing.
const TABLES = new Set([
  'bank_accounts',
  'bank_records',
  'bills',
  'cards',
  'categories',
  'incomes',
  'installment_payments',
  'installment_plans',
  'invoice_expenses',
  'invoices',
  'months',
  'people',
  'subscriptions',
  'user_settings',
])
type Row = Record<string, unknown>
type Answer = { data: Row[] | null; error: { message: string } | null }

const names = (row: Row) => {
  const columns = Object.keys(row)
  if (!columns.length || columns.some((name) => !/^[a-z_]+$/.test(name)))
    throw new Error('Coluna inválida.')
  return columns.join(',')
}

export function ownerClient(sql: Tx) {
  const from = (name: string) => {
    if (!TABLES.has(name)) throw new Error('Tabela inválida.')
    const table = `public.${name}`
    let write: 'update' | 'delete' | null = null
    let query = ''
    let values: string[] = []
    const filters: [string, string][] = []

    const run = async (): Promise<Answer> => {
      let text = query
      if (write) {
        // Never a whole table: the app always changes one row by its id.
        if (!filters.length) throw new Error('Falta o filtro.')
        text += ` where user_id = (select auth.uid())`
        for (const [column, value] of filters) {
          values.push(value)
          text += ` and ${column}::text = $${values.length}`
        }
      }
      try {
        const rows = await sql.unsafe(text, values)
        return {
          data: (rows[0]?.rows as Row[] | undefined) ?? null,
          error: null,
        }
      } catch {
        // The transaction is undone by whoever called; no data in the message.
        return { data: null, error: { message: `Falha em ${name}.` } }
      }
    }
    const chain = {
      select(columns: string) {
        if (!/^[a-z_:, ]+$/.test(columns)) throw new Error('Coluna inválida.')
        query = `select coalesce(json_agg(t), '[]'::json) as rows from (
          select ${columns} from ${table} where user_id = (select auth.uid())) t`
        return chain
      },
      retry: () => chain,
      insert(input: Row | Row[]) {
        const rows = Array.isArray(input) ? input : [input]
        const columns = names(rows[0])
        query = `insert into ${table} (${columns}) select ${columns}
          from json_populate_recordset(null::${table}, $1::text::json)`
        values = [JSON.stringify(rows)]
        return chain
      },
      update(set: Row) {
        const columns = names(set)
        write = 'update'
        query = `update ${table} set (${columns}) = (select ${columns}
          from json_populate_record(null::${table}, $1::text::json))`
        values = [JSON.stringify(set)]
        return chain
      },
      delete() {
        write = 'delete'
        query = `delete from ${table}`
        return chain
      },
      eq(column: string, value: string) {
        if (!/^[a-z_]+$/.test(column)) throw new Error('Coluna inválida.')
        filters.push([column, value])
        return chain
      },
      then<A, B>(
        done: (answer: Answer) => A | PromiseLike<A>,
        failed?: (reason: unknown) => B | PromiseLike<B>,
      ) {
        return run().then(done, failed)
      },
    }
    return chain
  }
  return { from }
}
