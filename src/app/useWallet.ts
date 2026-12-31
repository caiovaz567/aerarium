import { useWide } from './headerSlotContext'
import { useLook } from './look'

/**
 * The glass looks on a phone open as the wallet (features/carteira). On a
 * computer they keep every block and option of the usual pages, on glass.
 */
export function useWallet() {
  const { glass } = useLook()
  return !useWide() && glass
}
