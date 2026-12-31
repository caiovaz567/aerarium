import type { Finance } from '../../data/finance'
import { CASH, isBankKey, paidFromName } from '../../domain/banks'
import type { OutflowItem } from '../../domain/categories'
import { BankLogo } from '../../ui/BankLogo'
import { CardArt } from '../../ui/CardArt'
import { WalletIcon } from '../../ui/icons'

/** How it was paid: the card, a bank account (Pix or debit) or cash. */
export function paymentOf(finance: Finance, item: OutflowItem) {
  const card = finance.cards.find((row) => row.id === item.cardId)
  if (card)
    return {
      name: card.name,
      bank: '',
      logo: <CardArt card={card} size="xs" />,
    }
  const from = finance.bills.find((row) => row.id === item.id)?.paidFrom
  if (isBankKey(from))
    return {
      name: 'Pix ou débito',
      bank: paidFromName(from) ?? '',
      logo: <BankLogo bank={from} />,
    }
  return {
    name: from === CASH ? 'Dinheiro' : 'Sem cartão',
    bank: '',
    logo: <WalletIcon />,
  }
}
