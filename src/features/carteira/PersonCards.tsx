import { useState, type CSSProperties, type ReactNode } from 'react'
import { cardColor, deepColor } from '../../domain/cardColor'
import { formatMoney } from '../../domain/money'
import { Lens } from '../../glass/Lens'
import { CardArt } from '../../ui/CardArt'
import type { PersonCard } from './walletView'

const many = (count: number, one: string, more: string) =>
  count ? `${count} ${count === 1 ? one : more}` : null

/**
 * What someone bought, card by card, like the cards of the home: each opens
 * and closes its own list. With one card there is nothing to choose: open.
 */
export function PersonCards({
  cards,
  nameOf,
  row,
  check,
}: {
  readonly cards: readonly PersonCard[]
  /** What the card is here, read aloud: "Pai no Nubank". */
  readonly nameOf: (part: PersonCard) => string
  readonly row: (item: PersonCard['items'][number], alone: boolean) => ReactNode
  /** Its paid circle, for who can mark it. */
  readonly check?: ((part: PersonCard) => ReactNode) | undefined
}) {
  const [open, setOpen] = useState<readonly string[]>([])
  const sorted = [...cards].sort((a, b) => b.total - a.total)
  return sorted.map((part) => {
    const { card, items, total } = part
    const alone = cards.length === 1
    const shown = alone || open.includes(card.id)
    const plans = items.filter((item) => item.source === 'installment').length
    const tint = deepColor(cardColor(card))
    return (
      <section className="person-card" key={card.id} aria-label={nameOf(part)}>
        <div
          className="bank-card person"
          style={{ '--cc': tint } as CSSProperties}
        >
          <Lens tint={tint} />
          <button
            type="button"
            aria-expanded={shown}
            disabled={alone}
            onClick={() =>
              setOpen((list) =>
                shown
                  ? list.filter((id) => id !== card.id)
                  : [...list, card.id],
              )
            }
          >
            <CardArt card={card} size="xs" />
            <span className="bank-card-name">
              <b>{card.name}</b>
              <small>
                {[
                  many(items.length - plans, 'compra', 'compras'),
                  many(plans, 'parcela', 'parcelas'),
                ]
                  .filter(Boolean)
                  .join(' e ')}
              </small>
            </span>
            <strong>{formatMoney(total)}</strong>
          </button>
          {check?.(part)}
        </div>
        <div className="unfold" data-open={shown || undefined}>
          <div className="lines" inert={!shown}>
            <ul>{items.map((item) => row(item, items.length === 1))}</ul>
          </div>
        </div>
      </section>
    )
  })
}
