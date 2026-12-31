import type { ReactNode } from 'react'
import type { Card, Finance } from '../../data/finance'
import type { OutflowItem } from '../../domain/categories'
import { CardArt } from '../../ui/CardArt'
import { paymentOf } from './paymentOf'

function Paid({
  logo,
  children,
}: {
  readonly logo: ReactNode
  readonly children: ReactNode
}) {
  return (
    <span className="latest-pay">
      {logo}
      <span>{children}</span>
    </span>
  )
}

/** The same for what is always on a card: an installment, a subscription. */
export function OnCard({ card }: { readonly card: Card }) {
  return <Paid logo={<CardArt card={card} size="xs" />}>{card.name}</Paid>
}

/** Under the value of a purchase, in the glass looks: the logo and the name. */
export function Payment({
  finance,
  item,
}: {
  readonly finance: Finance
  readonly item: OutflowItem
}) {
  const { name, bank, logo } = paymentOf(finance, item)
  return (
    <Paid logo={logo}>
      {name}
      {bank && <span className="visually-hidden"> {bank}</span>}
    </Paid>
  )
}
