import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { loadMyShares, loadSharedWithMe, type SharedView } from './shared'
import { supabase } from './supabase'
import { useUserId } from './useFinance'

// The database tells right away what changed (useSharedLive); asking every
// minute is only for when that notice is lost, on a bad connection.
const EVERY_MINUTE = 60_000

export const sharedKey = (userId: string) => ['shared', userId] as const

/**
 * The other person: the owners who share their cards with them. Looks again
 * every minute once someone shares with them, or always with `live` (the shared
 * screen). With nobody sharing, only on coming back to the app.
 */
export function useSharedWithMe(live = true) {
  const userId = useUserId()
  const client = useQueryClient()
  return useQuery({
    queryKey: sharedKey(userId),
    queryFn: () =>
      loadSharedWithMe(
        userId,
        client.getQueryData<readonly SharedView[]>(sharedKey(userId)),
      ),
    refetchOnWindowFocus: 'always',
    refetchInterval: (query) =>
      live || query.state.data?.length ? EVERY_MINUTE : false,
  })
}

/**
 * The other person: the database tells this app the moment an owner's copy is
 * saved, so what they mark shows up by itself. One line open per account, and
 * only for who follows someone's cards. The phone drops it when the app is
 * away; on coming back it opens again and looks at what was missed.
 */
export function useSharedLive() {
  const userId = useUserId()
  const client = useQueryClient()
  const follows = Boolean(useSharedWithMe(false).data?.length)
  useEffect(() => {
    if (!follows) return
    const look = () =>
      void client.invalidateQueries({ queryKey: sharedKey(userId) })
    const line = supabase()
      .channel(`shares:${userId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'shares',
          filter: `viewer_id=eq.${userId}`,
        },
        look,
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') look()
      })
    return () => void supabase().removeChannel(line)
  }, [follows, userId, client])
}

export const mySharesKey = (userId: string) => ['my-shares', userId] as const

/**
 * The owner: whom they share with. Looks again every minute, so someone who
 * accepts while the app is open gets their copy without a reload.
 */
export function useMyShares(enabled = true) {
  const userId = useUserId()
  return useQuery({
    queryKey: mySharesKey(userId),
    queryFn: () => loadMyShares(userId),
    enabled,
    refetchInterval: EVERY_MINUTE,
  })
}
