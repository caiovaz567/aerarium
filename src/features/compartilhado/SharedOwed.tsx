import { today } from '../../data/useFinance'
import { monthToPay, owedAround, type OwedMonth } from '../../domain/owed'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { currentMonth } from '../../app/paths'
import type { SharedView } from '../../data/shared'
import { useSharedWithMe } from '../../data/useShared'
import { cents, formatMoney } from '../../domain/money'
import { monthName, type ISODate, type Month } from '../../domain/months'
import type { Card } from '../../data/finance'
import { awayText } from '../../domain/cardDates'
import { longDate } from '../cartao/cardView'
import { CardArt } from '../../ui/CardArt'
import { Lens } from '../../glass/Lens'
import { followHeight } from '../../glass/spring'
import { CalendarIcon, PersonIcon } from '../../ui/icons'
import { BigMoney } from '../carteira/BigMoney'
import { PixLine } from './PixLine'
import {
  firstDue,
  sharedDates,
  sharedFinance,
  sharedOwed,
} from './sharedFinance'

const KEY = 'aerarium.devo.recolhido'

/** The months that were open when the person put the block away. */
function readAway(): readonly string[] {
  try {
    return (localStorage.getItem(KEY) ?? '').split(',').filter(Boolean)
  } catch {
    return [] /* private mode: open every time */
  }
}
function saveAway(months: readonly string[]) {
  try {
    localStorage.setItem(KEY, months.join(','))
  } catch {
    /* private mode: only for this visit */
  }
}

/**
 * Glass looks, for someone who uses another person's cards: "Você deve", the
 * other side of their "Te devem", and the first thing on the home, since a
 * plain row was not seen. How much, the Pix, and each month still open. It
 * folds into one line, to leave the home to the person's own accounts, and
 * opens again by itself when there is a new month to pay. Nothing for whoever
 * follows nobody's cards.
 */
export function SharedOwed() {
  const views = useSharedWithMe(false).data ?? []
  return views.map((view) => <OneOwner key={view.ownerId} view={view} />)
}

/** Which cards have to be paid first, by their picture and name. */
function FirstDue({
  due,
  cards,
}: {
  readonly due: ISODate
  readonly cards: readonly Card[]
}) {
  const now = today()
  const many = cards.length > 1
  const verb =
    due < now ? (many ? 'Venceram' : 'Venceu') : many ? 'Vencem' : 'Vence'
  return (
    <div className="owed-first">
      <ul>
        {cards.map((card) => (
          <li key={card.id}>
            <CardArt card={card} size="xs" />
            <b>{card.name}</b>
          </li>
        ))}
      </ul>
      <p>
        {verb} {awayText(due, now)} <b>{longDate(due)}</b>
      </p>
    </div>
  )
}

function OneOwner({ view }: { readonly view: SharedView }) {
  const pane = useRef<HTMLDivElement>(null)
  useEffect(() => followHeight(pane.current), [])
  const finance = sharedFinance(view, currentMonth())
  const months = sharedOwed(view, finance)
  const lead = monthToPay(months, today())
  const { before, after, total } = owedAround(months, lead)
  const due = months.find((item) => item.ref === lead)?.due ?? cents(0)
  const first = firstDue(sharedDates(view, finance, lead))
  // Coming months do not ask for anything yet: only these open it again.
  const names = [...before.map((item) => item.ref), ...(due > 0 ? [lead] : [])]
    .filter((ref) => ref <= currentMonth())
    .map((ref) => `${view.ownerId}:${ref}`)
  const [away, setAway] = useState(readAway)
  const folded = names.length > 0 && names.every((name) => away.includes(name))
  const fold = (next: boolean) => {
    const others = away.filter((name) => !name.startsWith(`${view.ownerId}:`))
    const list = next ? [...others, ...names] : others
    setAway(list)
    saveAway(list)
  }
  const title = `${due > 0 ? 'Você deve' : 'Tudo pago'} ao ${view.ownerName}`
  const see = (month?: Month) =>
    `/compartilhado?de=${view.ownerId}${month ? `&mes=${month}` : ''}`

  const row = (item: OwedMonth, says: string) => (
    <li key={item.ref}>
      <span className="day" aria-hidden="true">
        <CalendarIcon />
      </span>
      <span className="line-text">
        <b>{monthName(item.ref)}</b>
        <small>{says}</small>
      </span>
      <span className="line-value">{formatMoney(item.due)}</span>
      <Link
        className="row-button"
        aria-label={`Ver ${monthName(item.ref).toLowerCase()} do ${view.ownerName}`}
        to={see(item.ref)}
      >
        Ver
      </Link>
    </li>
  )

  if (folded || due === 0)
    return (
      <section className="wallet-owed" aria-label={title}>
        <div className="glass wallet-pane" ref={pane}>
          <Lens />
          <ul key="line" className="owed-in">
            <li>
              <span className="day" aria-hidden="true">
                <PersonIcon />
              </span>
              <span className="line-text">
                <b>{due > 0 ? 'Você deve' : 'Tudo pago'}</b>
                <small>
                  {due > 0
                    ? `${monthName(lead).toLowerCase()}, ao ${view.ownerName}`
                    : `ao ${view.ownerName}`}
                </small>
              </span>
              {due > 0 && (
                <span className="line-value">{formatMoney(due)}</span>
              )}
              {folded ? (
                <button
                  type="button"
                  className="row-button"
                  aria-expanded={false}
                  aria-label={`Abrir: ${title}`}
                  onClick={() => fold(false)}
                >
                  Abrir
                </button>
              ) : (
                <Link className="row-button" to={see()}>
                  Ver
                </Link>
              )}
            </li>
          </ul>
        </div>
      </section>
    )
  return (
    <section className="wallet-owed" aria-label={title}>
      <div className="glass wallet-pane" ref={pane}>
        <Lens />
        <div className="owed-lead owed-in" key="lead">
          <div className="owed-head">
            <h3>
              {title}
              <small>em {monthName(lead).toLowerCase()}</small>
            </h3>
            <button
              type="button"
              className="row-button"
              aria-expanded
              aria-label={`Recolher: ${title}`}
              onClick={() => fold(true)}
            >
              Recolher
            </button>
          </div>
          <BigMoney value={due} />
          {first && <FirstDue {...first} />}
          <Link className="wide-action" to={see(lead)}>
            Ver as compras de {monthName(lead).toLowerCase()}
          </Link>
          {view.pixKey && (
            <ul className="owed-pix">
              <PixLine view={view} />
            </ul>
          )}
        </div>
        {before.length + after.length > 0 && (
          <>
            <ul className="owed-in">
              {before.map((item) => row(item, 'ficou aberto'))}
              {after.map((item) => row(item, 'vem aí'))}
            </ul>
            <p className="owed-total">
              Somando tudo <b>{formatMoney(total)}</b>
            </p>
          </>
        )}
      </div>
    </section>
  )
}
