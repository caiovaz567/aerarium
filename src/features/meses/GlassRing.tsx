import { animate } from 'motion'
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react'
import type { Finance } from '../../data/finance'
import type { CategoryGroup } from '../../domain/categories'
import { formatMoney, type Cents } from '../../domain/money'
import { still } from '../../glass/spring'
import { ringArcs, slicePath, type Arc } from './ringGeometry'

const SIZE = 220
const MIDDLE = SIZE / 2
const OUTER = 100
const INNER = 77

/**
 * The month's outflows in the glass looks: a ring of colored glass beads, each
 * lit from the top left like every other piece. What has no category is clear
 * glass. It pours in when it opens and flows to the new sizes when the month
 * changes. The bead of the open category stands out; a tap on one leaves only
 * that category in the list, until "Ver todas".
 */
export function GlassRing({
  finance,
  groups,
  total,
  open,
  alone,
  onPick,
}: {
  readonly finance: Finance
  readonly groups: readonly CategoryGroup[]
  readonly total: Cents
  readonly open: string | null
  /** The open category is the only one in the list. */
  readonly alone: boolean
  /** A bead was tapped; null brings every category back. */
  readonly onPick: (key: string | null) => void
}) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  // The same shares again are not a change to animate.
  const wanted = JSON.stringify(groups.map(({ key, share }) => [key, share]))
  const goal = useMemo(() => {
    const parts = JSON.parse(wanted) as [string, number][]
    const arcs = ringArcs(parts.map(([, share]) => share))
    return new Map(parts.map(([key], index) => [key, arcs[index]!]))
  }, [wanted])

  const [shown, setShown] = useState<ReadonlyMap<string, Arc>>(() => new Map())
  const now = useRef(shown)
  useEffect(() => {
    const begin = now.current
    const place = (part: number) => {
      now.current = new Map(
        [...goal].map(([key, [from, to]]) => {
          const middle = (from + to) / 2
          // The first time all pour from the top; later a new one just grows.
          const [oldFrom, oldTo] =
            begin.get(key) ?? (begin.size ? [middle, middle] : [0, 0])
          return [
            key,
            [
              oldFrom + (from - oldFrom) * part,
              oldTo + (to - oldTo) * part,
            ] as const,
          ]
        }),
      )
      setShown(now.current)
    }
    if (still()) return place(1)
    const run = animate(0, 1, {
      type: 'spring',
      visualDuration: begin.size ? 0.45 : 0.75,
      bounce: 0,
      onUpdate: place,
    })
    return () => run.stop()
  }, [goal])

  const picked = open !== null && goal.has(open)
  return (
    <div className="donut glass-ring">
      <svg
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        role="img"
        aria-label={`Saídas do mês por categoria, ${formatMoney(total)} no total`}
      >
        <defs>
          {/* The light of the rim: strong at the top left, back at the bottom */}
          <linearGradient
            id={`${id}rim`}
            gradientUnits="userSpaceOnUse"
            x1={SIZE * 0.2}
            y1={0}
            x2={SIZE * 0.8}
            y2={SIZE}
          >
            <stop offset="0" stopColor="#fff" stopOpacity=".95" />
            <stop offset=".45" stopColor="#fff" stopOpacity=".28" />
            <stop offset="1" stopColor="#fff" stopOpacity=".6" />
          </linearGradient>
          {/* Round like a tube: light gathers along both edges */}
          <radialGradient
            id={`${id}tube`}
            gradientUnits="userSpaceOnUse"
            cx={MIDDLE}
            cy={MIDDLE}
            r={OUTER}
          >
            <stop offset={INNER / OUTER} stopColor="#fff" stopOpacity=".34" />
            <stop offset=".83" stopColor="#fff" stopOpacity="0" />
            <stop offset=".91" stopColor="#fff" stopOpacity=".04" />
            <stop offset="1" stopColor="#fff" stopOpacity=".42" />
          </radialGradient>
        </defs>
        {[...shown].map(([key, arc]) => {
          const color = finance.categories.find((item) => item.id === key)
          const path = slicePath(MIDDLE, OUTER, INNER, arc)
          return (
            <g
              key={key}
              className={`bead${color ? '' : ' clear'}${picked ? (open === key ? ' on' : ' off') : ''}`}
              style={color ? ({ '--cat': color.color } as CSSProperties) : {}}
              onClick={() => onPick(key)}
            >
              <path className="bead-body" d={path} />
              <path d={path} fill={`url(#${id}tube)`} />
              <path
                d={path}
                fill="none"
                stroke={`url(#${id}rim)`}
                strokeWidth="1.1"
              />
            </g>
          )
        })}
      </svg>
      {alone ? (
        <button
          type="button"
          className="row-button ring-all"
          onClick={() => onPick(null)}
        >
          Ver todas
        </button>
      ) : (
        <div className="donut-center" aria-hidden="true">
          <small>Saídas</small>
          <b>{formatMoney(total)}</b>
        </div>
      )}
    </div>
  )
}
