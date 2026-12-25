// Takes the place of src/data/supabase.ts in the bundle: the app's own loading
// and saving code runs with the client of the request being answered, never
// with another one's.
import { AsyncLocalStorage } from 'node:async_hooks'

const current = new AsyncLocalStorage<unknown>()

export function supabase() {
  const client = current.getStore()
  if (!client) throw new Error('Sem conta definida.')
  return client
}
export const withClient = <T>(client: unknown, work: () => Promise<T>) =>
  current.run(client, work)
