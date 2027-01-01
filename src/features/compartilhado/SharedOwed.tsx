import { today } from '../../data/useFinance'
import {
  monthStands,
  monthToPay,
  owedAround,
  type OwedMonth,
} from '../../domain/owed'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { currentMonth } from '../../app/paths'
import type { Finance } from '../../data/finance'
import type { SharedView } from '../../data/shared'
import { useSharedWithMe } from '../../data/useShared'
import { cents, formatMoney } from '../../domain/money'
import { monthName, type Month } from '../../domain/months'
import { cardColor, deepColor } from '../../domain/cardColor'
import { DueCard } from '../carteira/DueCard'
import { LooseArt } from '../carteira/LooseArt'
import { LOOSE_COLOR } from '../carteira/looseColor'
import { CardArt } from '../../ui/CardArt'
import { Lens } from '../../glass/Lens'
import { followHeight } from '../../glass/spring'
import { PersonIcon } from '../../ui/icons'
import { BigMoney } from '../carteira/BigMoney'
import { PixLine } from './PixLine'
import { sharedFinance, sharedOpen, sharedOwed } from './sharedFinance'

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

/** What is still to pay in a month, one by one, in the color of each card. */
function OpenCards({
  view,
  finance,
  month,
}: {
  readonly view: SharedView
  readonly finance: Finance
  readonly month: Month
}) {
  const lent = view.lent.some((item) => item.month === month)
  return (
    <div
      className="left-cards"
      role="list"
      aria-label={`Falta pagar de ${monthName(month).toLowerCase()}`}
    >
      {sharedOpen(view, finance, month).map(({ card, amount, due }) =>
        card ? (
          <DueCard
            key={card.id}
            name={card.name}
            tint={deepColor(cardColor(card))}
            mark={<CardArt card={card} size="xs" />}
            total={amount}
            due={due}
          />
        ) : (
          <DueCard
            key="fora"
            name={lent ? 'Pix e dinheiro' : 'Fora dos cartões'}
            tint={LOOSE_COLOR}
            mark={<LooseArt />}
            total={amount}
            due={null}
          />
        ),
      )}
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

  // Each month is a piece of its own, by its name.
  const row = (item: OwedMonth) => (
    <li key={item.ref}>
      <span className="line-text">
        <b>{monthName(item.ref)}</b>
        <small className="month-tag">{monthStands(item, currentMonth())}</small>
      </span>
      <span className="line-value">{formatMoney(item.due)}</span>
      <Link
        className="row-button"
        aria-label={`Ver ${monthName(item.ref).toLowerCase()} do ${view.ownerName}`}
        to={see(item.ref)}
      >
        Ver
      </Link>
      {/* Late: each card still to pay, not only how much in all. */}
      {item.ref < lead && (
        <OpenCards view={view} finance={finance} month={item.ref} />
      )}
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
              <small>{title}</small>
              {monthName(lead)}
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
          <Link className="wide-action" to={see(lead)}>
            Ver as compras de {monthName(lead).toLowerCase()}
          </Link>
          <OpenCards view={view} finance={finance} month={lead} />
          {view.pixKey && (
            <ul className="owed-pix">
              <PixLine view={view} />
            </ul>
          )}
        </div>
        {before.length + after.length > 0 && (
          <>
            <ul className="owed-in owed-others">
              {[...before, ...after].map(row)}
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
