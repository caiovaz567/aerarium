import postgres from 'npm:postgres@3.4.5'
import { createClient } from 'npm:@supabase/supabase-js@2'
import {
  localGateway,
  manage,
  ownerOnly,
  readBody,
  transport,
} from '../_shared/mcpSecurity.ts'
const url = Deno.env.get('SUPABASE_URL')!
const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, {
  prepare: false,
  max: 2,
})
const local = localGateway(url)
const origins = local
  ? ['http://127.0.0.1:5173', 'http://127.0.0.1:5174']
  : [Deno.env.get('MCP_APP_ORIGIN') ?? 'https://aerarium-delta.vercel.app']
const allows = ownerOnly((name) => Deno.env.get(name), local)
Deno.serve(async (req) => {
  const http = transport(req, local, origins)
  if (http instanceof Response) return http
  const { reply, bearer } = http
  try {
    if (!bearer || bearer.startsWith('aer_'))
      return reply(401, { error: 'unauthorized' })
    const auth = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data, error } = await auth.auth.getUser(bearer)
    if (error || !data.user) return reply(401, { error: 'unauthorized' })
    const user = data.user.id
    const input = await readBody(req)
    if (input?.action === 'status') return reply(200, { enabled: allows(user) })
    if (!allows(user)) return reply(403, { error: 'not-enabled' })
    return reply(200, await sql.begin((tx) => manage(tx, user, input)))
  } catch {
    return reply(400, { error: 'failed' })
  }
})
