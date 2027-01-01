import { useEffect, useRef, useState } from 'react'
import type { Finance } from '../../data/finance'
import { today } from '../../data/useFinance'
import { cardColor, deepColor } from '../../domain/cardColor'
import { formatMoney, sumMoney } from '../../domain/money'
import { addMonths, monthName, type Month } from '../../domain/months'
import { Lens } from '../../glass/Lens'
import { followHeight } from '../../glass/spring'
import { CardArt } from '../../ui/CardArt'
import { CheckButton } from '../../ui/controls'
import { cardInvoiceView } from '../cartao/cardView'
import { DueCard } from './DueCard'
import { leftCards, type CardOutflow } from '../meses/monthView'

/**
 * The month turned with cards still to pay: they come along, on top of the new
 * month, until they are paid. Only shown here: their money stays in the month
 * they are of, where the balance already counted it.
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
  const pane = useRef<HTMLDivElement>(null)
  useEffect(() => followHeight(pane.current), [])
  const now = today()
  const all = leftCards(finance, month, now)
  // Paid here, it holds still with its mark, to be undone; gone next time.
  const [kept, setKept] = useState<readonly string[]>([])
  const items = all.filter(
    (item) => !item.invoice.paid || kept.includes(item.invoice.id),
  )
  if (!items.length) return null
  const from = addMonths(month, -1)
  const left = items.filter((item) => !item.invoice.paid)
  const name = monthName(from).toLowerCase()
  return (
    <section className="left-behind" aria-label={`Ficou de ${name}`}>
      <div className="glass wallet-pane" ref={pane}>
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
              <DueCard
                key={invoice.id}
                name={card.name}
                tint={deepColor(cardColor(card))}
                mark={<CardArt card={card} size="xs" />}
                total={item.total}
                due={due}
                says={
                  invoice.paid ? 'paga' : due ? undefined : `fatura de ${name}`
                }
                onOpen={() => onOpen(card.id, from)}
                check={
                  <CheckButton
                    checked={invoice.paid}
                    label={`fatura ${card.name} de ${name}`}
                    onChange={(paid) => {
                      setKept((list) => [...list, invoice.id])
                      onPaid(item, paid)
                    }}
                  />
                }
              />
            )
          })}
        </div>
      </div>
    </section>
  )
}
