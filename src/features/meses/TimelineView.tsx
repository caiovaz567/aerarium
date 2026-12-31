import { useState } from 'react'
import { useLook } from '../../app/look'
import type { Finance } from '../../data/finance'
import { today } from '../../data/useFinance'
import type { OutflowItem } from '../../domain/categories'
import { formatMoney, sumMoney } from '../../domain/money'
import type { Month } from '../../domain/months'
import {
  dayLabel,
  monthTimeline,
  NO_CARD_FILTER,
  timeLabel,
  timedItems,
  type TimedItem,
} from '../../domain/timeline'
import { CardArt } from '../../ui/CardArt'
import { CategoryBadge } from '../../ui/CategoryBadge'
import { CheckButton } from '../../ui/controls'
import { CardIcon, WalletIcon } from '../../ui/icons'
import { describeOutflow } from './outflowText'
import { Payment } from './Payment'

/** Paid state of a row: true/false for bills and loose plans, null otherwise. */
export type PaidOf = (item: OutflowItem) => boolean | null

/**
 * One outflow: category, name, time and card, value. Tapping opens it. In the
 * glass looks the card is its logo and name, under the value.
 */
export function OutflowRow({
  finance,
  item,
  time,
  sameCard = false,
  onOpen,
  paidOf,
  onPaid,
}: {
  readonly finance: Finance
  readonly item: OutflowItem
  readonly time: string | null
  /** The whole list is of one card, chosen above: not said again. */
  readonly sameCard?: boolean
  readonly onOpen: (item: OutflowItem) => void
  readonly paidOf?: PaidOf
  readonly onPaid?: (item: OutflowItem, paid: boolean) => void
}) {
  const { glass } = useLook()
  const text = describeOutflow(finance, item)
  const detail = [time, glass ? text.kind : text.detail]
    .filter(Boolean)
    .join(' · ')
  const category =
    finance.categories.find((row) => row.id === item.categoryId) ?? null
  const paid = paidOf?.(item) ?? null
  return (
    <li className={onPaid ? `with-check${paid ? ' paid' : ''}` : undefined}>
      {onPaid &&
        (paid === null ? (
          // Card purchases are paid with their invoice ("Por tipo").
          <span className="check-space" />
        ) : (
          <CheckButton
            checked={paid}
            label={text.title}
            onChange={(next) => onPaid(item, next)}
          />
        ))}
      <button
        type="button"
        className="timeline-row"
        onClick={() => onOpen(item)}
      >
        {item.source === 'other' ? (
          <span className="cat-badge round none" aria-hidden="true">
            <CardIcon />
          </span>
        ) : (
          <CategoryBadge category={category} shape="round" />
        )}
        <span className="timeline-text">
          <b>
            {text.title}
            {'fresh' in text && text.fresh && (
              <span className="fresh-pill">novo</span>
            )}
          </b>
          {'note' in text && text.note && (
            <span className="timeline-note">{text.note}</span>
          )}
          {detail && <small>{detail}</small>}
        </span>
        {glass && !sameCard && item.source !== 'other' ? (
          <span className="latest-end">
            <span className="timeline-value">{formatMoney(item.amount)}</span>
            <Payment finance={finance} item={item} />
          </span>
        ) : (
          <span className="timeline-value">{formatMoney(item.amount)}</span>
        )}
      </button>
    </li>
  )
}

/**
 * "Por data": the month's outflows newest first, grouped by day, with the time
 * when known; what has no date goes to "Fixos do mês". A row of the month's
 * cards filters it.
 */
export function TimelineView({
  finance,
  month,
  onOpen,
  paidOf,
  onPaid,
}: {
  readonly finance: Finance
  readonly month: Month
  readonly onOpen: (item: OutflowItem) => void
  /** Adds the paid circle at the start of bills and loose plans. */
  readonly paidOf?: PaidOf
  readonly onPaid?: (item: OutflowItem, paid: boolean) => void
}) {
  const [cardFilter, setCard] = useState<string | null>(null)
  const all = timedItems(month, finance)
  const everything = [...all.dated, ...all.fixed]
  if (!everything.length)
    return (
      <p className="empty-hint">Nenhuma saída ainda. Toca no + pra lançar.</p>
    )

  // Only the options this month has.
  const cardIds = new Set(
    everything.map((item) => item.cardId ?? NO_CARD_FILTER),
  )
  const cards = finance.cards.filter((card) => cardIds.has(card.id))
  // A card the month does not have any more (after an edit) is dropped.
  const cardId = cardFilter && cardIds.has(cardFilter) ? cardFilter : null
  const { days, fixed } = monthTimeline(month, finance, {
    cardId,
    categoryId: null,
  })
  const day = today()

  return (
    <div className="timeline">
      {cardIds.size > 1 && (
        // One row of cards that slides sideways; only this row scrolls, never
        // the page. Categories live in "Por categoria".
        <div
          className="card-filter"
          role="group"
          aria-label="Filtrar por cartão"
        >
          <button
            type="button"
            className="filter-chip"
            aria-pressed={cardId === null}
            onClick={() => setCard(null)}
          >
            Todos
          </button>
          {cards.map((card) => (
            <button
              type="button"
              key={card.id}
              className="filter-chip"
              aria-pressed={cardId === card.id}
              onClick={() => setCard(card.id)}
            >
              <CardArt card={card} size="xs" />
              {card.name}
            </button>
          ))}
          {cardIds.has(NO_CARD_FILTER) && (
            <button
              type="button"
              className="filter-chip"
              aria-pressed={cardId === NO_CARD_FILTER}
              onClick={() => setCard(NO_CARD_FILTER)}
            >
              <i className="wallet" aria-hidden="true">
                <WalletIcon />
              </i>
              Fora do cartão
            </button>
          )}
        </div>
      )}

      {!days.length && !fixed.length && (
        <p className="empty-hint">Nada com esse filtro.</p>
      )}

      {days.map((entry) => (
        <section
          className="timeline-day"
          key={entry.day}
          aria-label={dayLabel(entry.day, day)}
        >
          <h3 className="timeline-head">
            <span>{dayLabel(entry.day, day)}</span>
            <span>{formatMoney(entry.total)}</span>
          </h3>
          <ul className="timeline-list">
            {entry.items.map((item: TimedItem) => (
              <OutflowRow
                key={`${item.source}-${item.id}`}
                finance={finance}
                item={item}
                time={item.at ? timeLabel(item.at) : null}
                sameCard={cardId !== null}
                onOpen={onOpen}
                paidOf={paidOf}
                onPaid={onPaid}
              />
            ))}
          </ul>
        </section>
      ))}

      {fixed.length > 0 && (
        <section className="timeline-day" aria-label="Fixos do mês">
          <h3 className="timeline-head">
            <span>Fixos do mês</span>
            <span>
              {formatMoney(sumMoney(fixed.map((item) => item.amount)))}
            </span>
          </h3>
          <ul className="timeline-list">
            {fixed.map((item) => (
              <OutflowRow
                key={`${item.source}-${item.id}`}
                finance={finance}
                item={item}
                time={null}
                sameCard={cardId !== null}
                onOpen={onOpen}
                paidOf={paidOf}
                onPaid={onPaid}
              />
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
