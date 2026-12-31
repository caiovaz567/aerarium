import { useEffect, useRef } from 'react'
import { currentMonth } from '../../app/paths'
import { formatMoney, sumMoney } from '../../domain/money'
import { monthName, type Month } from '../../domain/months'
import type { OwedMonth } from '../../domain/owed'
import { CheckIcon } from '../../ui/icons'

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
  // The one picked is in sight, wherever it is in the row.
  useEffect(() => {
    const box = list.current
    const one = box?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (box && one)
      box.scrollLeft = one.offsetLeft - (box.clientWidth - one.offsetWidth) / 2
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
            onClick={() => onPick(item.ref)}
          >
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
