import { useMemo, useState, type ReactNode } from 'react'
import type { Finance } from '../../data/finance'
import { today } from '../../data/useFinance'
import { normalizeText, type OutflowItem } from '../../domain/categories'
import { formatMoney } from '../../domain/money'
import {
  dayLabel,
  latestOutflows,
  timeLabel,
  type TimedItem,
} from '../../domain/timeline'
import { CategoryBadge } from '../../ui/CategoryBadge'
import { describeOutflow } from '../meses/outflowText'
import { Payment } from '../meses/Payment'
import { paymentOf } from '../meses/paymentOf'

const PAGE = 60

/** What the owner bought, by day, whatever the invoice it falls in. */
function useLatest(finance: Finance) {
  return useMemo(() => {
    const months = new Set([
      ...finance.months.map((item) => item.ref),
      ...finance.invoices.map((item) => item.month),
    ])
    return latestOutflows([...months], finance)
  }, [finance])
}

function LatestRow({
  finance,
  item,
  withDay = false,
  onOpen,
}: {
  readonly finance: Finance
  readonly item: TimedItem
  readonly withDay?: boolean
  readonly onOpen: (item: OutflowItem) => void
}) {
  const text = describeOutflow(finance, item)
  const category =
    finance.categories.find((row) => row.id === item.categoryId) ?? null
  const detail = [
    withDay && dayLabel(item.day, today()),
    item.at && timeLabel(item.at),
    item.source === 'installment' && 'kind' in text && text.kind,
    !withDay && category?.name,
  ]
    .filter(Boolean)
    .join(withDay ? ', ' : ' · ')
  return (
    <li>
      <button
        type="button"
        className="timeline-row"
        onClick={() => onOpen(item)}
      >
        <CategoryBadge category={category} shape="round" />
        <span className="timeline-text">
          <b>{text.title}</b>
          {'note' in text && text.note && (
            <span className="timeline-note">{text.note}</span>
          )}
          {detail && <small>{detail}</small>}
        </span>
        <span className="latest-end">
          <span className="timeline-value">{formatMoney(item.amount)}</span>
          <Payment finance={finance} item={item} />
        </span>
      </button>
    </li>
  )
}

/** The last few, for the month's screen; nothing before the first purchase. */
export function LatestFew({
  finance,
  count,
  onOpen,
  children,
}: {
  readonly finance: Finance
  readonly count: number
  readonly onOpen: (item: OutflowItem) => void
  /** Wraps the list in the screen's own block. */
  readonly children: (list: ReactNode) => ReactNode
}) {
  const items = useLatest(finance).flatMap((day) => day.items)
  if (!items.length) return null
  return children(
    <ul className="timeline-list">
      {items.slice(0, count).map((item) => (
        <LatestRow
          key={`${item.source}-${item.id}`}
          finance={finance}
          item={item}
          withDay
          onOpen={onOpen}
        />
      ))}
    </ul>,
  )
}

/** All of them, newest first, with a search. */
export function LatestPage({
  finance,
  onOpen,
}: {
  readonly finance: Finance
  readonly onOpen: (item: OutflowItem) => void
}) {
  const [search, setSearch] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const days = useLatest(finance)
  const words = normalizeText(search).split(' ').filter(Boolean)
  const matches = (item: TimedItem) => {
    if (!words.length) return true
    const text = describeOutflow(finance, item)
    const payment = paymentOf(finance, item)
    const category = finance.categories.find(
      (row) => row.id === item.categoryId,
    )
    const all = normalizeText(
      [
        text.title,
        'note' in text ? text.note : null,
        payment.name,
        payment.bank,
        category?.name,
      ]
        .filter(Boolean)
        .join(' '),
    )
    return words.every((word) => all.includes(word))
  }
  const found = days
    .map((day) => ({ day: day.day, items: day.items.filter(matches) }))
    .filter((day) => day.items.length)
  const total = found.reduce((sum, day) => sum + day.items.length, 0)
  const shown = found.flatMap((day, index) => {
    const before = found
      .slice(0, index)
      .reduce((sum, item) => sum + item.items.length, 0)
    const items = day.items.slice(0, Math.max(0, limit - before))
    return items.length ? [{ ...day, items }] : []
  })
  return (
    <>
      <input
        type="search"
        className="latest-search"
        aria-label="Procurar compra"
        placeholder="Procurar por nome, cartão ou categoria"
        value={search}
        onChange={(event) => {
          setSearch(event.target.value)
          setLimit(PAGE)
        }}
      />
      {!shown.length && (
        <p className="page-note">
          {words.length ? 'Nada com esse nome.' : 'Nenhuma compra ainda.'}
        </p>
      )}
      <div className="timeline">
        {shown.map((day) => (
          <section
            className="timeline-day"
            key={day.day}
            aria-label={dayLabel(day.day, today())}
          >
            <h3 className="timeline-head">
              <span>{dayLabel(day.day, today())}</span>
            </h3>
            <ul className="timeline-list">
              {day.items.map((item) => (
                <LatestRow
                  key={`${item.source}-${item.id}`}
                  finance={finance}
                  item={item}
                  onOpen={onOpen}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>
      {total > limit && (
        <button
          type="button"
          className="see-all"
          onClick={() => setLimit(limit + PAGE)}
        >
          Ver mais antigas
        </button>
      )}
    </>
  )
}
