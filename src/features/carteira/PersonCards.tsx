import {
  useEffect,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from 'react'
import { cardColor, deepColor } from '../../domain/cardColor'
import type { Cents } from '../../domain/money'
import { formatMoney } from '../../domain/money'
import { Lens } from '../../glass/Lens'
import { CardArt } from '../../ui/CardArt'
import { CheckIcon, WalletIcon } from '../../ui/icons'
import type { PersonCard, WalletItem } from './walletView'

const many = (count: number, one: string, more: string) =>
  count ? `${count} ${count === 1 ? one : more}` : null

/** An open card and its list are one piece: the list begins behind its curve. */
const CURVE = 24

/** Hides what of each list has gone under its card, which stays on top. */
const tuck = () => {
  for (const head of document.querySelectorAll('.bank-card.person')) {
    const list = head.nextElementSibling?.querySelector('ul')
    if (!list) continue
    const under =
      head.getBoundingClientRect().bottom -
      CURVE -
      list.getBoundingClientRect().top
    list.style.setProperty('--under', `${Math.max(0, Math.round(under))}px`)
  }
}

/** Only says it: whoever is owed is who marks it. */
export const Paid = () => (
  <span className="card-paid">
    <CheckIcon />
    Pago
  </span>
)

/** What was not on a card: a Pix made for them, an installment apart. */
const LOOSE = 'fora'
const LOOSE_COLOR = '#33476b'

/**
 * What someone owes, place by place, like the cards of the home: each opens
 * and closes its own list, and stays on top while its list goes by. With one
 * place there is nothing to choose: open.
 */
export function PersonCards({
  cards,
  loose,
  nameOf,
  row,
  check,
  isPaid,
  dates,
}: {
  readonly cards: readonly PersonCard[]
  readonly loose: {
    readonly items: readonly WalletItem[]
    readonly total: Cents
  }
  /** What the card is here, read aloud: "Pai no Nubank". */
  readonly nameOf: (part: PersonCard) => string
  readonly row: (item: WalletItem, alone: boolean) => ReactNode
  /** Its paid circle, for who can mark it. */
  readonly check?: ((part: PersonCard) => ReactNode) | undefined
  /** What was already paid, for who can only see it; null is off the cards. */
  readonly isPaid?: (cardId: string | null, total: Cents) => boolean
  /** When the card closes and is due, for who has to pay in time. */
  readonly dates?: (cardId: string) => ReactNode
}) {
  const [open, setOpen] = useState<readonly string[]>([])
  const byPix = loose.items.some((item) => item.source === 'bill')
  const places = [
    ...cards.map((part) => ({
      key: part.card.id,
      name: part.card.name,
      said: nameOf(part),
      tint: deepColor(cardColor(part.card)),
      mark: <CardArt card={part.card} size="xs" />,
      items: part.items,
      total: part.total,
      check: check?.(part),
      paid: isPaid?.(part.card.id, part.total) ?? false,
      dates: dates?.(part.card.id),
    })),
    ...(loose.items.length
      ? [
          {
            key: LOOSE,
            name: byPix ? 'Pix e dinheiro' : 'Fora dos cartões',
            said: byPix ? 'Por Pix ou dinheiro' : 'Fora dos cartões',
            tint: LOOSE_COLOR,
            mark: (
              <span className="card-art xs loose" aria-hidden="true">
                <WalletIcon />
              </span>
            ),
            items: loose.items,
            total: loose.total,
            check: null,
            paid: isPaid?.(null, loose.total) ?? false,
            dates: null,
          },
        ]
      : []),
  ].sort((a, b) => b.total - a.total)

  useEffect(() => {
    // Captured: who scrolls is the dialog, its right side or the page.
    const on = { capture: true, passive: true }
    window.addEventListener('scroll', tuck, on)
    return () => window.removeEventListener('scroll', tuck, on)
  }, [])

  const toggle = (event: MouseEvent<HTMLElement>, key: string) => {
    // Closed from the top of the screen, half way down its list: the list goes
    // back to its start first, so the card does not move and what comes next
    // comes up to it.
    const place = event.currentTarget.closest('section')!
    const head = place.firstElementChild!
    const passed =
      head.getBoundingClientRect().top - place.getBoundingClientRect().top
    if (passed > 1) {
      let box: HTMLElement | null = place.parentElement
      while (box && box.scrollHeight <= box.clientHeight + 1)
        box = box.parentElement
      ;(box ?? document.documentElement).scrollTop -= passed
      // Whole again before it folds, and for the next time it opens.
      tuck()
    }
    setOpen((list) =>
      list.includes(key) ? list.filter((id) => id !== key) : [...list, key],
    )
  }

  return places.map((place) => {
    const { key, items } = place
    const alone = places.length === 1
    const shown = alone || open.includes(key)
    const plans = items.filter((item) => item.source === 'installment').length
    const pix = items.filter((item) => item.source === 'bill').length
    return (
      <section className="person-card" key={key} aria-label={place.said}>
        <div
          className="bank-card person"
          style={{ '--cc': place.tint } as CSSProperties}
          data-open={shown || undefined}
        >
          <Lens tint={place.tint} />
          <button
            type="button"
            aria-expanded={shown}
            disabled={alone}
            onClick={(event) => toggle(event, key)}
          >
            {place.mark}
            <span className="bank-card-name">
              <b>{place.name}</b>
              <small>
                {[
                  many(items.length - plans - pix, 'compra', 'compras'),
                  many(pix, 'pagamento', 'pagamentos'),
                  many(plans, 'parcela', 'parcelas'),
                ]
                  .filter(Boolean)
                  .join(' e ')}
              </small>
            </span>
            <span className="person-end">
              <strong>{formatMoney(place.total)}</strong>
              <span data-on={place.paid || undefined}>
                {place.paid && <Paid />}
              </span>
            </span>
            {place.dates}
          </button>
          {place.check}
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
