import { useEffect, useState } from 'react'
import type { Finance } from '../../data/finance'
import { today } from '../../data/useFinance'
import { cardColor, deepColor } from '../../domain/cardColor'
import { formatMoney, sumMoney } from '../../domain/money'
import { addMonths, monthName, type Month } from '../../domain/months'
import { Lens } from '../../glass/Lens'
import { wakeLens } from '../../glass/lensEngine'
import { CardArt } from '../../ui/CardArt'
import { CheckButton } from '../../ui/controls'
import { cardInvoiceView } from '../cartao/cardView'
import { DueCard } from './DueCard'
import { leftCards, type CardOutflow } from '../meses/monthView'

/**
 * The month turned with cards still to pay: they come along, on top of the new
 * month, until they are paid. Only shown here: their money stays in the month
 * they are of, where the balance already counted it. A card paid shows its mark
 * and leaves; with the last one, the whole block does.
 */
export function LeftBehind({
  finance,
  month,
  onOpen,
  onPaid,
}: {
  /** What is saved. */
  readonly finance: Finance
  readonly month: Month
  readonly onOpen: (cardId: string, month: Month) => void
  readonly onPaid: (item: CardOutflow, paid: boolean) => void
}) {
  const now = today()
  const all = leftCards(finance, month, now)
  const left = all.filter((item) => !item.invoice.paid)
  // One paid here stays folded in its place: it leaves, and comes back with
  // "Desfazer", by the same movement.
  const [seen, setSeen] = useState<readonly string[]>([])
  const [first] = useState(() => left.map((item) => item.invoice.id))
  const fresh = left.filter((item) => !seen.includes(item.invoice.id))
  if (fresh.length) setSeen([...seen, ...fresh.map((item) => item.invoice.id)])
  const items = all.filter((item) => seen.includes(item.invoice.id))
  const count = left.length
  // The glass below is drawn again while it moves.
  useEffect(() => wakeLens(1900), [count])
  // With all paid it stays there, folded: one marked as not paid after all,
  // even on another device, opens it again instead of popping up.
  if (!all.length) return null
  const from = addMonths(month, -1)
  const name = monthName(from).toLowerCase()
  return (
    <section
      className="left-behind"
      aria-label={`Ficou de ${name}`}
      data-gone={!count || undefined}
      inert={!count}
    >
      <div className="glass wallet-pane">
        <Lens />
        <h3>
          {left.length ? `Falta pagar de ${name}` : `Tudo pago de ${name}`}
          {left.length > 1 && (
            <b>{formatMoney(sumMoney(left.map((item) => item.total)))}</b>
          )}
        </h3>
        <div className="left-cards" role="list">
          {items.map((item) => {
            const { card, invoice } = item
            const { due } = cardInvoiceView(card, finance, from, now)
            return (
              <div
                key={invoice.id}
                className="left-row"
                data-gone={invoice.paid || undefined}
                data-late={!first.includes(invoice.id) || undefined}
                aria-hidden={invoice.paid || undefined}
                inert={invoice.paid}
              >
                <div>
                  <DueCard
                    name={card.name}
                    tint={deepColor(cardColor(card))}
                    mark={<CardArt card={card} size="xs" />}
                    total={item.total}
                    due={due}
                    says={
                      invoice.paid
                        ? 'paga'
                        : due
                          ? undefined
                          : `fatura de ${name}`
                    }
                    onOpen={() => onOpen(card.id, from)}
                    check={
                      <CheckButton
                        checked={invoice.paid}
                        label={`fatura ${card.name} de ${name}`}
                        onChange={(paid) => onPaid(item, paid)}
                      />
                    }
                  />
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}
