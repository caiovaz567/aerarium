// What scripts/copy-prod-to-dev.mjs reads and writes: one account's data,
// through RLS, like the app.

// Parents before children, so every foreign key finds its row.
export const TABLES = [
  'categories',
  'people',
  'cards',
  'months',
  'bills',
  'invoices',
  'incomes',
  'invoice_expenses',
  'installment_plans',
  'installment_payments',
  'subscriptions',
  'bank_accounts',
  'bank_records',
  'user_settings',
]

async function readAll(client, table) {
  const rows = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await client
      .from(table)
      .select('*')
      .range(from, from + 999)
    if (error) throw new Error(`Lendo ${table}: ${error.message}`)
    rows.push(...data)
    if (data.length < 1000) return rows
  }
}

/** Without the production owner: development fills in who is signed in. */
const withoutOwner = (row) => {
  const copy = { ...row }
  delete copy.user_id
  return copy
}

async function insert(client, table, rows) {
  for (let from = 0; from < rows.length; from += 500) {
    const { error } = await client
      .from(table)
      .insert(rows.slice(from, from + 500))
    if (error) throw new Error(`Gravando ${table}: ${error.message}`)
  }
}

export async function readData(client) {
  const copy = {}
  for (const table of TABLES) copy[table] = await readAll(client, table)
  return copy
}

/** Replaces everything this account has with the copy. */
export async function replaceData(db, userId, copy) {
  // Children first, then parents (cascades clean the rest).
  for (const table of [
    'shares',
    'user_settings',
    'bank_records',
    'bank_accounts',
    'subscriptions',
    'installment_plans',
    'months',
    'cards',
    'people',
    'categories',
  ]) {
    const column = table === 'shares' ? 'owner_id' : 'user_id'
    const { error } = await db.from(table).delete().eq(column, userId)
    if (error) throw new Error(`Limpando ${table}: ${error.message}`)
  }

  const rows = (table) => copy[table].map(withoutOwner)
  await insert(db, 'categories', rows('categories'))
  // Only their names: their accounts are of the other project.
  await insert(
    db,
    'people',
    copy.people.map(({ id, name }) => ({ id, name })),
  )
  await insert(db, 'cards', rows('cards'))
  await insert(db, 'months', rows('months'))
  await insert(db, 'bills', rows('bills'))
  // The database freezes a paid invoice's total when it is marked paid, and
  // then pays every installment in it. So the paid ones go in before what is
  // inside them, with the frozen total as their only amount: the total comes
  // out the same, and the payments are the original ones, none made up.
  await insert(
    db,
    'invoices',
    rows('invoices').map((row) =>
      row.paid ? { ...row, other_amount: row.closed_total } : row,
    ),
  )
  // What was paid back can point to its invoice.
  await insert(db, 'incomes', rows('incomes'))
  await insert(db, 'invoice_expenses', rows('invoice_expenses'))
  await insert(db, 'installment_plans', rows('installment_plans'))
  await insert(db, 'installment_payments', rows('installment_payments'))
  await insert(db, 'subscriptions', rows('subscriptions'))
  // Their own amount back; changing it clears "estimated", so that goes after.
  for (const { id, other_amount, estimated } of copy.invoices.filter(
    (row) => row.paid,
  ))
    for (const change of [{ other_amount }, { estimated }]) {
      const { error } = await db.from('invoices').update(change).eq('id', id)
      if (error) throw new Error(`Gravando fatura paga: ${error.message}`)
    }
  await insert(db, 'bank_accounts', rows('bank_accounts'))
  await insert(db, 'bank_records', rows('bank_records'))
  await insert(
    db,
    'user_settings',
    rows('user_settings').map((row) => ({ ...row, daily_email: false })),
  )
}
