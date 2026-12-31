// Fills the demo account (development only) with fictitious data that looks
// like a real person's months: to show the app, take screenshots or import
// the screens into Figma without anyone's real numbers.
// The account is created by `npm run e2e:user` (or by `npm run local`, on the
// Supabase on this computer); this wipes and refills it.
import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { DEFAULT_CATEGORIES } from '../src/domain/categories'
import {
  addMonths,
  dateInSaoPaulo,
  month,
  monthOf,
  monthsBetween,
} from '../src/domain/months'

const EMAIL = 'aerarium.demo@example.test'

const development = JSON.parse(
  readFileSync('supabase/development.json', 'utf8'),
)
const env = Object.fromEntries(
  readFileSync(process.env.DEMO_ENV_FILE ?? '.env.local', 'utf8')
    .split(/\r?\n/)
    .map((line) => line.match(/^([A-Z0-9_]+)=(.*)$/))
    .filter((match) => match !== null)
    .map((match) => [match[1], match[2]!.trim()]),
)
// The Supabase on this computer, or the development project; never production.
const local = /^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(
  String(env.VITE_SUPABASE_URL),
)
if (
  !local &&
  (development.purpose !== 'development-only' ||
    !String(env.VITE_SUPABASE_URL).includes(development.projectRef))
)
  throw new Error('Operação recusada: só no ambiente de desenvolvimento.')

const db = createClient(
  env.VITE_SUPABASE_URL!,
  env.VITE_SUPABASE_PUBLISHABLE_KEY!,
  { auth: { persistSession: false } },
)
const login = await db.auth.signInWithPassword({
  email: EMAIL,
  password: env.E2E_PASSWORD!,
})
if (login.error || login.data.user?.email !== EMAIL)
  throw new Error('Sem a conta demo. Rode npm run e2e:user antes.')

async function ok(request: PromiseLike<{ error: { message: string } | null }>) {
  const { error } = await request
  if (error) throw new Error(error.message)
}
const id = (n: number) =>
  `de300000-0000-4000-8000-${String(n).padStart(12, '0')}`
const category = (name: string) =>
  id(40 + DEFAULT_CATEGORIES.findIndex((item) => item.name === name))
const money = (value: number) => value.toFixed(2)
// Written as if October 2026 were the current month, then moved to today's.
const shift = monthsBetween(
  month('2026-10'),
  monthOf(dateInSaoPaulo(new Date())),
)
const moved = (ref: string) => addMonths(month(ref.slice(0, 7)), shift)

for (const table of [
  'months',
  'cards',
  'installment_plans',
  'subscriptions',
  'categories',
])
  await ok(db.from(table).delete().not('id', 'is', null))

const cards = [
  { n: 1, name: 'Nubank', color: '#820AD1', closing: 28, due: 5 },
  { n: 2, name: 'Itaú Platinum', color: '#EC7000', closing: 2, due: 10 },
  { n: 3, name: 'Inter Gold', color: '#FF7A00', closing: 10, due: 17 },
]
await ok(
  db.from('cards').insert(
    cards.map((card) => ({
      id: id(card.n),
      name: card.name,
      color: card.color,
      closing_day: card.closing,
      due_day: card.due,
      sort_order: card.n,
    })),
  ),
)
await ok(
  db.from('categories').insert(
    DEFAULT_CATEGORIES.map((item, index) => ({
      id: id(40 + index),
      name: item.name,
      color: item.color,
      icon: item.icon,
      sort_order: index,
    })),
  ),
)

// Four months; the last one is the current month.
const months = ['2026-07', '2026-08', '2026-09', '2026-10'].map(moved)
const monthId = (index: number) => id(10 + index)
await ok(
  db
    .from('months')
    .insert(
      months.map((ref, index) => ({ id: monthId(index), ref: `${ref}-01` })),
    ),
)

await ok(
  db.from('installment_plans').insert(
    [
      ['Notebook', 1, 349.9, 10, '2026-06-01', 'Compras'],
      ['Geladeira', 2, 289.0, 12, '2026-03-01', 'Moradia'],
      ['Curso de inglês', 3, 199.0, 6, '2026-08-01', 'Educação'],
      ['Passagens aéreas', 1, 412.5, 4, '2026-09-01', 'Lazer'],
      ['Dentista', null, 150.0, 5, '2026-08-01', 'Saúde'],
    ].map(([description, card, amount, total, first, cat], index) => ({
      id: id(20 + index),
      card_id: card ? id(card as number) : null,
      description,
      installment_amount: money(amount as number),
      total_installments: total,
      first_month: `${moved(first as string)}-01`,
      occurred_at: `${moved(first as string)}-03T16:42:00-03:00`,
      category_id: category(cat as string),
    })),
  ),
)

await ok(
  db.from('subscriptions').insert(
    [
      ['Netflix', 1, 44.9, 8],
      ['Spotify', 1, 21.9, 12],
      ['iCloud 200 GB', 2, 14.9, 3],
      ['Academia', 3, 119.9, 15],
      ['Amazon Prime', 2, 19.9, 20],
    ].map(([name, card, amount, day]) => ({
      card_id: id(card as number),
      name,
      amount: money(amount as number),
      charge_day: day,
      category_id: category(name === 'Academia' ? 'Saúde' : 'Assinaturas'),
    })),
  ),
)

const incomes = months.flatMap((_, index) => [
  { month_id: monthId(index), description: 'Salário', amount: '6800.00' },
  ...(index % 2
    ? [
        {
          month_id: monthId(index),
          description: 'Freela',
          amount: '900.00',
          sort_order: 1,
        },
      ]
    : []),
])
await ok(db.from('incomes').insert(incomes, { defaultToNull: false }))

const bills = [
  ['Aluguel', 1850, 'Moradia', 5],
  ['Condomínio', 420, 'Moradia', 8],
  ['Conta de luz', 186.4, 'Moradia', 12],
  ['Internet', 109.9, 'Moradia', 15],
  ['Plano de saúde', 389, 'Saúde', 10],
  ['Celular', 59.9, 'Outros', 20],
] as const
await ok(
  db.from('bills').insert(
    months.flatMap((ref, index) =>
      bills.map(([description, amount, cat, day], order) => {
        // Past months are paid; in the current one only what was due already.
        const paid = index < 3 || day <= 5
        return {
          month_id: monthId(index),
          description,
          amount: money(amount + (order === 2 ? index * 7.35 : 0)),
          category_id: category(cat),
          sort_order: order,
          paid,
          paid_on: paid ? `${ref}-${String(day).padStart(2, '0')}` : null,
        }
      }),
    ),
    { defaultToNull: false },
  ),
)

const invoiceId = (month: number, card: number) => id(100 + month * 10 + card)
await ok(
  db.from('invoices').insert(
    months.flatMap((_, index) =>
      cards.map((card) => ({
        id: invoiceId(index, card.n),
        card_id: id(card.n),
        month_id: monthId(index),
      })),
    ),
    { defaultToNull: false },
  ),
)

// Purchases: the same shops come back every month, on other days and values.
const shops = [
  ['Mercado Pão de Açúcar', 'Alimentação', 212.4],
  ['iFood', 'Alimentação', 48.9],
  ['Uber', 'Transporte', 23.7],
  ['Posto Shell', 'Transporte', 180],
  ['Farmácia Drogasil', 'Saúde', 67.35],
  ['Padaria Real', 'Alimentação', 18.5],
  ['Cinema', 'Lazer', 56],
  ['Amazon', 'Compras', 129.9],
  ['Restaurante Madero', 'Alimentação', 142.8],
  ['Livraria', 'Educação', 74.9],
  ['Renner', 'Compras', 219.9],
  ['99', 'Transporte', 17.4],
  ['Hortifruti', 'Alimentação', 86.15],
  ['Petshop', 'Outros', 95],
] as const
const expenses = months.flatMap((ref, index) => {
  const [year, month] = ref.split('-').map(Number) as [number, number]
  // What an invoice charges was bought the month before.
  const before = new Date(Date.UTC(year, month - 2, 1))
  // The current month's invoices are still filling: fewer purchases.
  const count = index === 3 ? 16 : 22
  return Array.from({ length: count }, (_, turn) => {
    const [description, cat, base] = shops[(turn * 5 + index) % shops.length]!
    const day = 1 + ((turn * 7 + index * 3) % 27)
    const spent = new Date(before)
    spent.setUTCDate(day)
    const hour = 8 + ((turn * 5) % 13)
    return {
      invoice_id: invoiceId(index, 1 + (turn % 3)),
      description,
      amount: money(base * (0.8 + ((turn + index) % 5) * 0.1)),
      spent_on: spent.toISOString().slice(0, 10),
      occurred_at: `${spent.toISOString().slice(0, 10)}T${String(hour).padStart(2, '0')}:${String((turn * 17) % 60).padStart(2, '0')}:00-03:00`,
      category_id: category(cat),
    }
  })
})
await ok(db.from('invoice_expenses').insert(expenses))

// Paid last, so the database freezes each total and pays its installments.
for (const index of [0, 1, 2])
  for (const card of cards)
    await ok(
      db
        .from('invoices')
        .update({
          paid: true,
          paid_on: `${months[index]}-${String(card.due).padStart(2, '0')}`,
        })
        .eq('id', invoiceId(index, card.n)),
    )
await ok(
  db.from('installment_payments').insert(
    ['2026-08', '2026-09'].map(moved).map((ref) => ({
      plan_id: id(24),
      month: `${ref}-01`,
      paid_on: `${ref}-12`,
    })),
  ),
)

// On this computer only: other people using the cards, each on more than one at
// the same time, to try the person's month.
if (local) {
  const VINI = id(900)
  await ok(
    db
      .from('user_settings')
      .upsert(
        { user_id: login.data.user!.id, other_person: 'Pai' },
        { onConflict: 'user_id' },
      ),
  )
  await ok(db.from('people').delete().not('id', 'is', null))
  await ok(
    db
      .from('people')
      .insert({ id: VINI, user_id: login.data.user!.id, name: 'Vini' }),
  )
  const ref = months[3]!
  const bought = (
    card: number,
    description: string,
    amount: number,
    cat: string,
    day: string,
    whose: object,
  ) => ({
    invoice_id: invoiceId(3, card),
    description,
    amount: money(amount),
    spent_on: `${ref}-${day}`,
    occurred_at: `${ref}-${day}T14:20:00-03:00`,
    category_id: category(cat),
    ...whose,
  })
  const pai = { for_other: true }
  const vini = { person_id: VINI }
  await ok(
    db
      .from('invoice_expenses')
      .insert([
        bought(1, 'Posto de gasolina', 180, 'Transporte', '04', pai),
        bought(1, 'Loja de ferramentas', 96.4, 'Compras', '02', pai),
        bought(2, 'Farmácia', 92.1, 'Saúde', '05', pai),
        bought(3, 'Churrascaria', 154.9, 'Alimentação', '06', pai),
      ]),
  )
  await ok(
    db
      .from('invoice_expenses')
      .insert([
        bought(3, 'Tênis de corrida', 159.9, 'Compras', '03', vini),
        bought(1, 'Ingresso de show', 220, 'Lazer', '07', vini),
      ]),
  )
  await ok(
    db.from('installment_plans').insert({
      id: id(26),
      card_id: id(1),
      description: 'Pneus',
      installment_amount: '210.00',
      total_installments: 4,
      first_month: `${moved('2026-09')}-01`,
      category_id: category('Transporte'),
      for_other: true,
    }),
  )
}

console.log(
  `Conta demo pronta: ${EMAIL} (senha: E2E_PASSWORD em .env.local). ${expenses.length} compras em ${months.length} meses.`,
)
