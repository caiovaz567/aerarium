import postgres from 'npm:postgres@3.4.5'
import { pluggyGateway } from './bank.ts'
import { server } from './server.ts'
import { localGateway, ownerOnly } from '../_shared/mcpSecurity.ts'
const db = postgres(Deno.env.get('SUPABASE_DB_URL')!, {
  max: 3,
  prepare: false,
})
const local = localGateway(Deno.env.get('SUPABASE_URL')!)
const origins = (Deno.env.get('MCP_ORIGINS') ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter((s) => s.startsWith('https://'))
Deno.serve(
  server(
    db,
    local,
    ownerOnly((name) => Deno.env.get(name), local),
    pluggyGateway((name) => Deno.env.get(name) ?? ''),
    origins,
  ),
)
