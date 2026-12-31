import { useLayoutEffect, useRef } from 'react'
import { currentMonth } from '../../app/paths'
import { formatMoney, sumMoney } from '../../domain/money'
import { monthName, type Month } from '../../domain/months'
import type { OwedMonth } from '../../domain/owed'
import { springFrom, still } from '../../glass/spring'
import { CheckIcon } from '../../ui/icons'

const STEADY = { bounce: 0 }

/** Where things are on the page, whatever the dialog around it does. */
const spots = (page: Element) => {
  const top = page.getBoundingClientRect().top
  const at = (node: Element | null) =>
    node ? node.getBoundingClientRect().top - top : null
  return {
    months: at(page.querySelector('.owed-months')),
    views: at(page.querySelector('.segmented.views')),
    action: page.querySelector('.split-side > .wide-action'),
  }
}

/**
 * From one month to another: what is new comes in from the side of the month
 * picked, and what only moved up or down (a button came or went) glides there.
 */
function turn(page: Element, before: ReturnType<typeof spots>, side: 1 | -1) {
  const after = spots(page)
  const moved = (from: number | null, to: number | null) =>
    from === null || to === null ? 0 : from - to
  springFrom(
    page.querySelector('.owed-months'),
    { y: moved(before.months, after.months) },
    STEADY,
  )
  if (after.action !== before.action)
    springFrom(after.action, { opacity: 0 }, STEADY)
  springFrom(
    page.querySelector('.page-hero > p'),
    { x: side * 24, opacity: 0 },
    STEADY,
  )
  const down = moved(before.views, after.views)
  let index = 0
  for (const part of page.querySelectorAll('.split-main > *'))
    if (part.matches('.segmented.views')) springFrom(part, { y: down }, STEADY)
    else
      springFrom(
        part,
        { x: side * 64, y: down, opacity: 0 },
        { ...STEADY, delay: Math.min(index++, 8) * 0.025 },
      )
}

/**
 * The months of a debt, to go from one to another without leaving the page:
 * a list on a computer, one row that slides on a phone.
 */
export function OwedMonths({
  months,
  picked,
  onPick,
}: {
  readonly months: readonly OwedMonth[]
  readonly picked: Month
  readonly onPick: (month: Month) => void
}) {
  const list = useRef<HTMLDivElement>(null)
  const last = useRef<{
    month: Month
    button: HTMLElement
    spots: ReturnType<typeof spots> | null
  }>(null)
  useLayoutEffect(() => {
    const box = list.current
    const one = box?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (!box || !one) return
    const from = last.current
    last.current = { month: picked, button: one, spots: null }
    // The one picked is in sight, wherever it is in the row.
    const left = one.offsetLeft - (box.clientWidth - one.offsetWidth) / 2
    if (!from || from.month === picked || still()) {
      box.scrollLeft = left
      return
    }
    box.scrollTo({ left, behavior: 'smooth' })
    springFrom(one.querySelector('.owed-mark'), {
      x: from.button.offsetLeft - one.offsetLeft,
      y: from.button.offsetTop - one.offsetTop,
    })
    const page = box.closest('.split')
    if (page && from.spots) turn(page, from.spots, picked > from.month ? 1 : -1)
  }, [picked])
  if (months.length < 2) return null
  const now = currentMonth()
  const said = ({ ref, due }: OwedMonth) =>
    due === 0
      ? 'pago'
      : ref < now
        ? 'ficou aberto'
        : ref === now
          ? 'esse mês'
          : 'vem aí'
  const total = sumMoney(months.map((item) => item.due))
  return (
    <section className="owed-months" aria-label="Meses">
      <div role="group" aria-label="Ver o mês" ref={list}>
        {months.map((item) => (
          <button
            type="button"
            key={item.ref}
            aria-pressed={item.ref === picked}
            onClick={(event) => {
              const page = event.currentTarget.closest('.split')
              if (last.current && page) last.current.spots = spots(page)
              onPick(item.ref)
            }}
          >
            {item.ref === picked && (
              <span className="owed-mark" aria-hidden="true" />
            )}
            <span>
              {monthName(item.ref)}
              {item.ref.slice(0, 4) !== now.slice(0, 4) &&
                ` ${item.ref.slice(0, 4)}`}
              <small>{said(item)}</small>
            </span>
            {item.due > 0 ? (
              <b>{formatMoney(item.due)}</b>
            ) : (
              <i aria-hidden="true">
                <CheckIcon />
              </i>
            )}
          </button>
        ))}
      </div>
      <p>
        Somando tudo <b>{formatMoney(total)}</b>
      </p>
    </section>
  )
}
