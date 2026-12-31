/** Where a slice begins and ends, in radians, clockwise from the top. */
export type Arc = readonly [from: number, to: number]

const TURN = 2 * Math.PI
/** A share smaller than this could not be seen, so it is drawn this big. */
const LEAST = 0.017
/** Empty space between two slices. */
const GAP = 0.034

/** One arc per share, in the same order, around the whole ring. */
export function ringArcs(shares: readonly number[]): Arc[] {
  const raised = shares.map((share) => Math.max(share, LEAST))
  const sum = raised.reduce((total, share) => total + share, 0)
  const gap = shares.length > 1 ? GAP : 0
  return raised.map((share, index) => {
    const before = raised.slice(0, index).reduce((a, b) => a + b, 0)
    return [
      (before / sum) * TURN + gap / 2,
      ((before + share) / sum) * TURN - gap / 2,
    ]
  })
}

/** A piece of ring with round corners, as an SVG path. */
export function slicePath(
  middle: number,
  outer: number,
  inner: number,
  [from, to]: Arc,
): string {
  const at = (radius: number, angle: number) =>
    `${(middle + radius * Math.sin(angle)).toFixed(2)},${(middle - radius * Math.cos(angle)).toFixed(2)}`
  const size = to - from
  if (size <= 0.001) return ''
  if (size >= TURN - 0.001) {
    // The only category: a whole ring, the inside cut out by going back.
    const circle = (radius: number, way: 0 | 1) =>
      `M${at(radius, 0)}A${radius},${radius},0,1,${way},${at(radius, Math.PI)}A${radius},${radius},0,1,${way},${at(radius, 0)}Z`
    return circle(outer, 1) + circle(inner, 0)
  }
  const half = Math.sin(Math.min(size, Math.PI) / 2)
  const round = Math.min(
    8,
    (outer - inner) / 2,
    (outer * half) / (1 + half),
    half < 1 ? (inner * half) / (1 - half) : Infinity,
  )
  const turnOut = Math.asin(round / (outer - round))
  const turnIn = Math.asin(round / (inner + round))
  const sideOut = (outer - round) * Math.cos(turnOut)
  const sideIn = (inner + round) * Math.cos(turnIn)
  const corner = `A${round.toFixed(2)},${round.toFixed(2)},0,0,1,`
  const long = (turn: number) => (size - 2 * turn > Math.PI ? 1 : 0)
  return [
    `M${at(sideOut, from)}`,
    `${corner}${at(outer, from + turnOut)}`,
    `A${outer},${outer},0,${long(turnOut)},1,${at(outer, to - turnOut)}`,
    `${corner}${at(sideOut, to)}`,
    `L${at(sideIn, to)}`,
    `${corner}${at(inner, to - turnIn)}`,
    `A${inner},${inner},0,${long(turnIn)},0,${at(inner, from + turnIn)}`,
    `${corner}${at(sideIn, from)}Z`,
  ].join('')
}
