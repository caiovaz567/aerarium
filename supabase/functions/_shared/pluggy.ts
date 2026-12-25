// Meu Pluggy (Open Finance), for the functions that read the bank. The keys
// come from the secrets and never leave: errors carry only the step and the
// HTTP status.
const PLUGGY = 'https://api.pluggy.ai'

type Env = (name: string) => string
type Paged<T> = { results: T[] }
export type PluggyItem = {
  id: string
  status: string
  lastUpdatedAt?: string | null
  connector?: { name?: string | null } | null
}
type Account = {
  id: string
  type: string
  name: string
  marketingName?: string | null
  number?: string | null
  balance?: number | null
  creditData?: {
    balanceCloseDate?: string | null
    balanceDueDate?: string | null
    creditLimit?: number | null
    availableCreditLimit?: number | null
  } | null
}
type Transaction = {
  id: string
  description: string
  amount: number
  date: string
  status?: string
  creditCardMetadata?: {
    installmentNumber?: number | null
    totalInstallments?: number | null
    totalAmount?: number | null
    billId?: string | null
  } | null
}
type Bill = { id: string; dueDate: string; totalAmount: number }

export const itemIds = (env: Env) =>
  env('PLUGGY_ITEM_IDS')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)

/** The keys and at least one bank connection are set. */
export const pluggyReady = (env: Env) =>
  itemIds(env).length > 0 &&
  Boolean(env('PLUGGY_CLIENT_ID') && env('PLUGGY_CLIENT_SECRET'))

export type Pluggy = Awaited<ReturnType<typeof connectPluggy>>

export async function connectPluggy(env: Env, ask: typeof fetch = fetch) {
  const signIn = await ask(`${PLUGGY}/auth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      clientId: env('PLUGGY_CLIENT_ID'),
      clientSecret: env('PLUGGY_CLIENT_SECRET'),
    }),
  })
  if (!signIn.ok) throw new Error(`Pluggy auth: ${signIn.status}`)
  const { apiKey } = (await signIn.json()) as { apiKey: string }

  async function get<T>(path: string): Promise<T> {
    const response = await ask(`${PLUGGY}${path}`, {
      headers: { 'X-API-KEY': apiKey },
    })
    if (!response.ok)
      throw new Error(`Pluggy ${path.split('?')[0]}: ${response.status}`)
    return (await response.json()) as T
  }

  /**
   * Transactions with the cursor pagination (GET /v2/transactions; the page
   * based listing answers 410 for accounts created since June 2026). `next` is
   * a query string ready to use.
   */
  async function transactions(accountId: string, from: string | null) {
    const items: Transaction[] = []
    let query = `?accountId=${accountId}${from ? `&dateFrom=${from}` : ''}`
    for (let guard = 0; guard < 200; guard++) {
      const data = await get<{ results: Transaction[]; next?: string | null }>(
        `/v2/transactions${query}`,
      )
      items.push(...data.results)
      if (!data.next) return items
      query = data.next.includes('?')
        ? data.next.slice(data.next.indexOf('?'))
        : `?${data.next}`
    }
    return items
  }

  return {
    item: (id: string) => get<PluggyItem>(`/items/${id}`),

    /**
     * Asks Pluggy to look at the bank now (it does it by itself once a day).
     * Too soon (once an hour) or not allowed is not an error: the daily look
     * still happens.
     */
    async refresh(id: string) {
      const response = await ask(`${PLUGGY}/items/${id}`, {
        method: 'PATCH',
        headers: { 'X-API-KEY': apiKey, 'Content-Type': 'application/json' },
        body: '{}',
      })
      return { id, ok: response.ok, code: response.status }
    },

    /** One connection's credit cards, with their purchases and closed bills. */
    async cards(itemId: string, from: string | null) {
      const result = {
        accounts: [] as {
          id: string
          itemId: string
          name: string
          number: string | null
          closeDate: string | null
          dueDate: string | null
          creditLimit: number | null
          availableLimit: number | null
          /** The whole debt on the card, not the open bill. */
          balance: number | null
        }[],
        transactions: [] as {
          id: string
          accountId: string
          description: string
          amount: number
          date: string
          pending: boolean
          installmentNumber: number | null
          totalInstallments: number | null
          totalAmount: number | null
          billId: string | null
        }[],
        bills: [] as {
          id: string
          accountId: string
          dueDate: string
          totalAmount: number
        }[],
      }
      const accounts = (
        await get<Paged<Account>>(`/accounts?itemId=${itemId}`)
      ).results.filter((account) => account.type === 'CREDIT')
      for (const account of accounts) {
        result.accounts.push({
          id: account.id,
          itemId,
          name: account.marketingName || account.name,
          number: account.number ?? null,
          closeDate: account.creditData?.balanceCloseDate ?? null,
          dueDate: account.creditData?.balanceDueDate ?? null,
          creditLimit: account.creditData?.creditLimit ?? null,
          availableLimit: account.creditData?.availableCreditLimit ?? null,
          balance: account.balance ?? null,
        })
        for (const transaction of await transactions(account.id, from))
          result.transactions.push({
            id: transaction.id,
            accountId: account.id,
            description: transaction.description,
            amount: transaction.amount,
            date: transaction.date,
            pending: transaction.status === 'PENDING',
            installmentNumber:
              transaction.creditCardMetadata?.installmentNumber ?? null,
            totalInstallments:
              transaction.creditCardMetadata?.totalInstallments ?? null,
            totalAmount: transaction.creditCardMetadata?.totalAmount ?? null,
            billId: transaction.creditCardMetadata?.billId ?? null,
          })
        // Bills only exist for some institutions; none is not an error.
        const bills = await get<Paged<Bill>>(
          `/bills?accountId=${account.id}`,
        ).catch(() => ({ results: [] as Bill[] }))
        for (const bill of bills.results)
          result.bills.push({
            id: bill.id,
            accountId: account.id,
            dueDate: bill.dueDate,
            totalAmount: bill.totalAmount,
          })
      }
      return result
    },
  }
}
