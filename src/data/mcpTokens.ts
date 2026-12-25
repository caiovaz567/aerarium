import { supabase } from './supabase'

export type Scope = 'read' | 'write' | 'delete'
export type TokenInfo = {
  id: string
  name: string
  scopes: Scope[]
  created_at: string
  last_used_at: string | null
  expires_at: string | null
  revoked_at: string | null
}

async function command<T>(body: Record<string, unknown>) {
  const { data, error } = await supabase().functions.invoke<T>('mcp-tokens', {
    body,
  })
  if (error || !data) throw Error('Falha ao acessar os tokens.')
  return data
}
/** True only for the app's owner. */
export const mcpEnabled = async () =>
  (await command<{ enabled: boolean }>({ action: 'status' })).enabled === true
export const listTokens = async () =>
  (await command<{ tokens: TokenInfo[] }>({ action: 'list' })).tokens
export const createToken = async (
  name: string,
  scopes: Scope[],
  days: number | null,
) =>
  (await command<{ token: string }>({ action: 'create', name, scopes, days }))
    .token
export const revokeToken = (id: string) => command({ action: 'revoke', id })
