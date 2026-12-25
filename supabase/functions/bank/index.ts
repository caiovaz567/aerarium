// Open Finance through Meu Pluggy (personal use, free). A thin, read-only
// proxy: it answers only the app's owner (PLUGGY_OWNER_USER_ID), keeps the
// Pluggy keys on the server and returns the credit card accounts, their
// transactions and bills. What to do with them is decided in the app
// (src/domain/bank.ts), which writes through RLS like any other change.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { connectPluggy, itemIds, pluggyReady } from '../_shared/pluggy.ts'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  })

const env = (name: string) => Deno.env.get(name) ?? ''

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (request.method !== 'POST') return reply(405, { error: 'method' })

  // Who is asking comes from their own session token.
  const token = request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) return reply(401, { error: 'unauthorized' })
  const auth = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: user } = await auth.auth.getUser(token)
  if (!user.user) return reply(401, { error: 'unauthorized' })

  const owner = env('PLUGGY_OWNER_USER_ID')
  const items = itemIds(env)
  const enabled = Boolean(owner) && user.user.id === owner && pluggyReady(env)

  const body = await request.json().catch(() => ({}))
  if (body?.action === 'status') return reply(200, { enabled })
  if (!enabled) return reply(403, { error: 'not-enabled' })
  if (body?.action !== 'fetch' && body?.action !== 'refresh')
    return reply(400, { error: 'action' })

  const from =
    typeof body.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.from)
      ? body.from
      : null

  try {
    const pluggy = await connectPluggy(env)

    // Ask Pluggy to look at the bank now (it does it by itself once a day).
    // Each answer is only "asked or not": too soon (once an hour) or not
    // allowed is not an error, the daily look still happens.
    if (body.action === 'refresh') {
      const asked: { id: string; ok: boolean; code: number }[] = []
      for (const itemId of items) asked.push(await pluggy.refresh(itemId))
      return reply(200, { asked })
    }

    type Cards = Awaited<ReturnType<typeof pluggy.cards>>
    const result = {
      items: [] as {
        id: string
        status: string
        lastUpdatedAt: string | null
      }[],
      accounts: [] as Cards['accounts'],
      transactions: [] as Cards['transactions'],
      bills: [] as Cards['bills'],
    }
    for (const itemId of items) {
      const item = await pluggy.item(itemId)
      result.items.push({
        id: item.id,
        status: item.status,
        lastUpdatedAt: item.lastUpdatedAt ?? null,
      })
      const cards = await pluggy.cards(itemId, from)
      result.accounts.push(...cards.accounts)
      result.transactions.push(...cards.transactions)
      result.bills.push(...cards.bills)
    }
    return reply(200, result)
  } catch (error) {
    console.error('bank', (error as Error).message)
    // Only the step and the HTTP status: never a key or a body.
    return reply(502, { error: 'pluggy', step: (error as Error).message })
  }
})
