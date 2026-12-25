import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { Buffer } from 'node:buffer'
import { isIP } from 'node:net'
import type postgres from 'npm:postgres@3.4.5'
import { z } from 'npm:zod@4.1.12'

export type Tx = postgres.TransactionSql
export const hash = (value: string) =>
  createHash('sha256').update(value).digest('hex')
export const uuid = z
  .string()
  .regex(/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i)
export const scope = z.enum(['read', 'write', 'delete'])
export type Scope = z.infer<typeof scope>
export type Token = { id: string; user_id: string; scopes: Scope[] }

// Only the app's owner uses the integration: MCP_OWNER_USER_ID, or the owner
// of Open Finance (PLUGGY_OWNER_USER_ID) when it is not set. Without either,
// nobody; on this computer (fictitious data), every account.
export type Allows = (user: string) => boolean
export function ownerOnly(
  env: (name: string) => string | undefined,
  local: boolean,
): Allows {
  const owner =
    env('MCP_OWNER_USER_ID')?.trim() || env('PLUGGY_OWNER_USER_ID')?.trim()
  return (user) => (owner ? user === owner : local)
}

const command = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('create'),
    name: z.string().trim().min(1).max(60),
    scopes: z.array(scope).min(1).max(3),
    days: z.int().min(1).max(3650).nullable(),
  }),
  z.strictObject({ action: z.literal('list') }),
  z.strictObject({ action: z.literal('revoke'), id: uuid }),
])

// Only called with the verified Supabase session's subject, never a PAT.
export async function manage(sql: Tx, user: string, body: unknown) {
  const input = command.parse(body)
  if (input.action === 'list') {
    const tokens =
      await sql`select id,name,scopes,created_at,last_used_at,expires_at,revoked_at
    from private.mcp_tokens where user_id=${user} order by created_at desc`
    return { tokens }
  }
  if (input.action === 'revoke') {
    await sql`update private.mcp_tokens set revoked_at=now()
     where id=${input.id} and user_id=${user} and revoked_at is null`
    return { ok: true }
  }
  // The random public selector doubles as a unique salt in the hashed PAT.
  const id = crypto.randomUUID()
  const token = 'aer_' + id + '.' + randomBytes(32).toString('hex')
  await sql`insert into private.mcp_tokens (id,user_id,name,digest,scopes,expires_at)
   values (${id},${user},${input.name},${hash(token)},${sql.array(input.scopes)}::text[],
      now() + ${input.days}::int * interval '1 day')`
  return { token }
}

export async function authenticate(
  sql: Tx,
  bearer: string,
  allows: Allows,
): Promise<Token | null> {
  const selector = /^aer_([a-f0-9-]{36})\.[a-f0-9]{64}$/.exec(bearer)?.[1]
  const id =
    uuid.safeParse(selector).data ?? '00000000-0000-0000-0000-000000000000'
  // Serialize with revocation and previous receipts for this token.
  const [row] = await sql<(Token & { digest: string; active: boolean })[]>`
 select id,user_id,scopes,digest, revoked_at is null and (expires_at is null or expires_at>clock_timestamp()) as active
 from private.mcp_tokens where id=${id} for update`
  const matches = timingSafeEqual(
    Buffer.from(hash(bearer)),
    Buffer.from(row?.digest ?? '0'.repeat(64)),
  )
  return matches && row?.active && allows(row.user_id)
    ? { id: row.id, user_id: row.user_id, scopes: row.scopes }
    : null
}

export async function allowed(sql: postgres.Sql, bucket: string, max: number) {
  const [row] =
    await sql`insert into private.mcp_limits as l (bucket,minute,hits)
 values (${hash(bucket)},date_trunc('minute',statement_timestamp()),1)
 on conflict(bucket) do update set minute=excluded.minute,
 hits=case when l.minute<excluded.minute then 1 else l.hits+1 end returning hits`
  return row.hits <= max
}

export const localGateway = (url: string) =>
  /^http:\/\/(?:kong|127\.0\.0\.1|localhost|supabase_kong_\w+):/.test(url)

// Hosted behind the Supabase gateway only. Never use the client-supplied
// left end of a forwarded chain. Missing IPs share a conservative bucket.
export function clientAddress(headers: Headers) {
  const edge = headers.get('cf-connecting-ip')
  const last = headers.get('x-forwarded-for')?.split(',').at(-1)?.trim()
  for (const ip of [edge, last]) {
    if (ip && isIP(ip) === 4) return ip
    if (ip && isIP(ip) === 6 && !ip.includes('%'))
      return new URL('https://[' + ip + ']').hostname
  }
  return 'unknown'
}

export function transport(req: Request, local: boolean, origins: string[]) {
  const origin = req.headers.get('origin')
  const headers = new Headers({
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    'Strict-Transport-Security': 'max-age=31536000',
    Vary: 'Origin',
    Allow: 'POST, OPTIONS',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers':
      'authorization, content-type, apikey, x-client-info, mcp-protocol-version',
  })
  const reply = (status: number, body?: unknown) =>
    body === undefined
      ? new Response(null, { status, headers })
      : Response.json(body, { status, headers })
  const url = new URL(req.url)
  const proto =
    req.headers.get('x-forwarded-proto') ?? url.protocol.slice(0, -1)
  if (
    (!local && proto !== 'https') ||
    (origin !== null && !origins.includes(origin))
  )
    return reply(403)
  if (origin) headers.set('Access-Control-Allow-Origin', origin)
  if (req.method === 'OPTIONS') return reply(204)
  if (req.method !== 'POST') return reply(405)
  if (
    req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !==
    'application/json'
  )
    return reply(415)
  const bearer =
    /^Bearer (\S+)$/i.exec(req.headers.get('authorization') ?? '')?.[1] ?? ''
  return { reply, bearer }
}

export async function readBody(req: Request) {
  const reader = req.body?.getReader()
  if (!reader) return null
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let size = 0,
    body = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > 16384) {
      await reader.cancel()
      throw new RangeError()
    }
    body += decoder.decode(value, { stream: true })
  }
  return JSON.parse(body + decoder.decode())
}
