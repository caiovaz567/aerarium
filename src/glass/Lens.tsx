import {
  useEffect,
  useRef,
  useSyncExternalStore,
  type CSSProperties,
} from 'react'
import { useWide } from '../app/headerSlotContext'
import { useLook } from '../app/look'
import { addPiece, LYING, sceneUrl, setScene, wakeLens } from './lensEngine'

/**
 * Turns its parent into a piece of glass. The parent keeps the CSS blur until
 * (and unless) the lens is drawn. Nothing in the "atual" look. With a tint
 * ("#rrggbb") it is colored glass: a bank card.
 */
export function Lens({ tint }: { readonly tint?: string }) {
  const { glass } = useLook()
  return glass ? <Piece tint={tint} /> : null
}

/**
 * The same, for a block of the usual pages on a computer. On phones, and in a
 * dialog, blocks sit on the dialog's own glass: never glass over glass.
 */
export function BlockLens() {
  const { glass } = useLook()
  return useWide() && glass ? <Piece /> : null
}

function Piece({ tint }: { readonly tint?: string | undefined }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const colored = tint !== undefined
  useEffect(() => {
    const node = canvas.current!
    // A block inside a dialog (the chart of an invoice) has no glass of its
    // own. A bank card does: its color tells it from the dialog's glass.
    if (!colored && node.parentElement?.parentElement?.closest('.modal')) return
    return addPiece(node)
  }, [colored])
  useEffect(() => wakeLens(), [tint])
  return (
    <canvas ref={canvas} className="lens" data-tint={tint} aria-hidden="true" />
  )
}

const onTurn = (onChange: () => void) => {
  const query = window.matchMedia(LYING)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

/** The picture behind everything, for the glass looks. */
export function Scenery() {
  const { look, shade } = useLook()
  const scene = look === 'atual' ? null : (`${look}-${shade}` as const)
  const picture = useSyncExternalStore(onTurn, () => scene && sceneUrl(scene))
  useEffect(() => {
    if (scene) void setScene(scene)
    wakeLens(700)
  }, [scene, picture])
  return scene ? (
    <>
      <div
        className="scene"
        style={{ '--scene-picture': `url("${picture}")` } as CSSProperties}
        aria-hidden="true"
      />
      <div className="scene-edge" aria-hidden="true" />
    </>
  ) : null
}
