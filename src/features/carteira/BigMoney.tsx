import { animate } from 'motion'
import { useEffect, useRef } from 'react'
import { still } from '../../glass/spring'
import { cents, formatMoney, type Cents } from '../../domain/money'

/** "R$", "2.205" and ",65" apart, so the whole part can be the big one. */
function pieces(value: Cents) {
  const text = formatMoney(value)
  const start = text.search(/\d/)
  const comma = text.indexOf(',')
  return [
    text.slice(0, start).trim(),
    text.slice(start, comma),
    text.slice(comma),
  ] as const
}

/** The one big number of a screen; it counts to its new value. */
export function BigMoney({
  value,
  className = '',
}: {
  readonly value: Cents
  readonly className?: string
}) {
  const shown = useRef(value)
  const node = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const from = shown.current
    shown.current = value
    if (from === value || still()) return
    const spans = node.current!.children
    const write = (amount: number) =>
      pieces(cents(Math.round(amount))).forEach((text, index) => {
        spans[index]!.textContent = text
      })
    const run = animate(from, value, {
      duration: 0.7,
      ease: [0.2, 0.8, 0.2, 1],
      onUpdate: write,
    })
    return () => {
      run.stop()
      write(value)
    }
  }, [value])
  const [sign, whole, rest] = pieces(value)
  return (
    <p className={`big-money ${className}`.trim()}>
      <span className="visually-hidden">{formatMoney(value)}</span>
      <span ref={node} aria-hidden="true">
        <small>{sign}</small>
        <b>{whole}</b>
        <small>{rest}</small>
      </span>
    </p>
  )
}
