import { animate } from 'motion'
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import type { ChartPoint } from '../../domain/chartSeries'
import { formatMoney } from '../../domain/money'
import { monthLabel, monthShort, type Month } from '../../domain/months'
import { still } from '../../glass/spring'
import { monotonePath } from '../cartao/chartGeometry'
import { pointStatus } from '../cartao/cardView'

const TOP = 66
const LABELS = 38

/** From the first month with something to the last one. */
function withoutEnds(points: readonly ChartPoint[]) {
  const has = points.map((point) => point.total > 0)
  const first = has.indexOf(true)
  return first < 0 ? [] : points.slice(first, has.lastIndexOf(true) + 1)
}

/**
 * The invoice month by month in the glass looks: one thin line from side to
 * side, straight on the glass, with the bank's color only under it. The mark
 * stays in the middle and the line runs under it, dragged by a finger, so any
 * month can be reached; a forecast is fainter.
 */
export function GlassLine({
  points: all,
  selected,
  current,
  onSelect,
}: {
  readonly points: readonly ChartPoint[]
  readonly selected: Month
  readonly current: Month
  readonly onSelect: (month: Month) => void
}) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  const box = useRef<HTMLDivElement>(null)
  const curve = useRef<SVGPathElement>(null)
  const [width, setWidth] = useState(0)
  /** The height its place gives it; 0 where it sets its own. */
  const [room, setRoom] = useState(0)
  const points = withoutEnds(all)
  const last = points.length - 1
  const found = points.findIndex((point) => point.month === selected)
  const index =
    found >= 0 ? found : selected < (points[0]?.month ?? '') ? 0 : last

  /** The month under the mark, with the way in between: 2.5 is half way. */
  const [at, setAt] = useState(index)
  const now = useRef(index)
  const held = useRef(false)
  const run = useRef<{ stop: () => void } | null>(null)
  const put = useCallback((place: number) => {
    now.current = place
    setAt(place)
  }, [])
  const glide = useCallback(
    (to: number) => {
      run.current?.stop()
      if (still()) return put(to)
      run.current = animate(now.current, to, {
        type: 'spring',
        visualDuration: 0.38,
        bounce: 0,
        onUpdate: put,
      })
    },
    [put],
  )
  // Picked from outside (a tap, the keys): under a finger, the finger leads.
  useEffect(() => {
    if (!held.current && now.current !== index) glide(index)
  }, [index, glide])
  useEffect(() => () => run.current?.stop(), [])

  const enough = points.length > 1
  useLayoutEffect(() => {
    const node = box.current
    if (!node) return
    const measure = () => {
      setWidth(node.clientWidth)
      const given = parseFloat(
        getComputedStyle(node).getPropertyValue('--room'),
      )
      setRoom(given ? node.clientHeight : 0)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [enough])

  const slot = Math.max(76, Math.min(118, width / 5))
  // More room, a taller chart.
  const plot = room
    ? Math.max(128, room - TOP - LABELS)
    : width < 560
      ? 128
      : 290
  const base = TOP + plot
  const height = base + LABELS
  const top = Math.max(1, ...points.map((point) => point.total))
  const coords = points.map((point, i) => ({
    x: i * slot,
    y: base - 8 - (point.total / top) * (plot - 8),
  }))
  const line = enough ? monotonePath(coords) : ''
  const area = line
    ? `${line}L${coords[last]!.x},${base}L${coords[0]!.x},${base}Z`
    : ''
  // Charged up to here; a forecast after.
  const cut =
    slot *
    points.reduce(
      (until, point, i) =>
        point.kind === 'real' ||
        (point.kind === 'empty' && point.month <= current)
          ? i
          : until,
      0,
    )

  const [dot, setDot] = useState({ x: 0, y: 0 })
  useLayoutEffect(() => {
    const path = curve.current
    if (!path) return
    const x = Math.max(0, Math.min(last, at)) * slot
    let low = 0
    let high = path.getTotalLength()
    for (let i = 0; i < 18; i++) {
      const middle = (low + high) / 2
      if (path.getPointAtLength(middle).x < x) low = middle
      else high = middle
    }
    const { y } = path.getPointAtLength(low)
    setDot({ x, y })
    // The line is only there once the width is known.
  }, [at, last, slot, line, width])

  if (!enough)
    return (
      <p className="page-note glass-line-none">
        O histórico aparece a partir da segunda fatura.
      </p>
    )

  const near = (place: number) => Math.max(0, Math.min(last, Math.round(place)))
  const press = (event: ReactPointerEvent<SVGSVGElement>) => {
    const { left } = event.currentTarget.getBoundingClientRect()
    const from = now.current
    const x = event.clientX
    let picked = index
    let moved = false
    let speed = 0
    let before = { x, time: event.timeStamp }
    const pick = (to: number) => {
      if (to !== picked) onSelect(points[to]!.month)
      picked = to
    }
    const move = (next: PointerEvent) => {
      if (!moved && Math.abs(next.clientX - x) < 5) return
      if (!moved) run.current?.stop()
      moved = held.current = true
      const time = Math.max(1, next.timeStamp - before.time)
      speed = (speed + (before.x - next.clientX) / slot / time) / 2
      before = { x: next.clientX, time: next.timeStamp }
      const free = from + (x - next.clientX) / slot
      const kept = Math.max(0, Math.min(last, free))
      // Past the first or the last month it gives a little, and comes back.
      put(kept + (free - kept) * 0.25)
      pick(near(free))
    }
    const end = (last: PointerEvent) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      held.current = false
      // A flick goes on for a moment; a tap goes to the month under it.
      const thrown = last.timeStamp - before.time < 80 ? speed * 190 : 0
      const to = moved
        ? near(now.current + thrown)
        : near(from + (x - left - width / 2) / slot)
      if (last.type === 'pointercancel' && !moved) return
      pick(to)
      glide(to)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }

  const point = points[index]!
  const offset = width / 2 - at * slot
  const forecast = point.kind === 'forecast'
  const valueX = width / 2
  // Above the line all along its own width, also where that comes down.
  const lineAt = (x: number) => {
    const i = Math.max(0, Math.min(last - 1, Math.floor(x / slot)))
    const [a, b] = [coords[i]!, coords[i + 1]!]
    const part = Math.max(0, Math.min(1, (x - a.x) / slot))
    // Eased like the curve, flat near each month.
    return a.y + (b.y - a.y) * part * part * (3 - 2 * part)
  }
  const over = Math.min(
    dot.y - 10,
    ...[-52, -34, -17, 17, 34, 52].map((by) => lineAt(valueX - offset + by)),
  )
  const valueY = Math.max(forecast ? 42 : 20, over - 14)
  return (
    <div
      className="glass-line"
      ref={box}
      tabIndex={0}
      role="group"
      aria-label="Meses do gráfico. As setas trocam de mês."
      onKeyDown={(event) => {
        const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
        const next = step && points[index + step]
        if (!next) return
        event.preventDefault()
        event.nativeEvent.stopImmediatePropagation()
        onSelect(next.month)
      }}
    >
      <p className="visually-hidden" aria-live="polite">
        {monthLabel(point.month)}, {formatMoney(point.total)},{' '}
        {pointStatus(point, current).text}
      </p>
      {width > 0 && (
        <svg
          width={width}
          height={height}
          aria-hidden="true"
          onPointerDown={press}
        >
          <defs>
            <linearGradient id={`${id}a`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--accent)" stopOpacity=".62" />
              <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
            </linearGradient>
            <linearGradient id={`${id}v`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--ink)" stopOpacity=".8" />
              <stop offset="1" stopColor="var(--ink)" stopOpacity="0" />
            </linearGradient>
            <clipPath id={`${id}c`}>
              <rect x="-20" y="0" width={cut + 20} height={height} />
            </clipPath>
            <clipPath id={`${id}f`}>
              <rect x={cut} y="0" width={slot * last + 40} height={height} />
            </clipPath>
            <clipPath id={`${id}e`}>
              <rect width={width} height={height} />
            </clipPath>
          </defs>
          <g clipPath={`url(#${id}e)`}>
            <g transform={`translate(${offset} 0)`}>
              <g clipPath={`url(#${id}c)`}>
                <path d={area} fill={`url(#${id}a)`} />
                <path d={line} className="glass-line-thread" ref={curve} />
              </g>
              <g clipPath={`url(#${id}f)`} opacity=".42">
                <path d={area} fill={`url(#${id}a)`} />
                <path d={line} className="glass-line-thread" />
              </g>
            </g>
          </g>
          <g transform={`translate(${offset} 0)`}>
            <rect
              x={dot.x - 0.75}
              y={dot.y}
              width="1.5"
              height={Math.max(0, base - dot.y)}
              fill={`url(#${id}v)`}
            />
            <circle className="glass-line-halo" cx={dot.x} cy={dot.y} r="11" />
            <circle className="glass-line-dot" cx={dot.x} cy={dot.y} r="5.5" />
            {points.map((item, i) => {
              const x = offset + i * slot
              if (x < -30 || x > width + 30) return null
              return (
                <text
                  key={item.month}
                  x={i * slot}
                  y={height - 4}
                  textAnchor="middle"
                  className={item.month === point.month ? 'on' : undefined}
                >
                  {monthShort(item.month).slice(0, 3)}
                </text>
              )
            })}
          </g>
          <text x={valueX} y={valueY} textAnchor="middle" className="value">
            {formatMoney(point.total)}
          </text>
          {forecast && (
            <text x={valueX} y={valueY - 22} textAnchor="middle">
              previsão
            </text>
          )}
        </svg>
      )}
    </div>
  )
}
