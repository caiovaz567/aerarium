import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { currentMonth } from '../../app/paths'
import type { SharedView } from '../../data/shared'
import { useSharedWithMe } from '../../data/useShared'
import { formatMoney, sumMoney } from '../../domain/money'
import { monthName, monthShort, type Month } from '../../domain/months'
import { Lens } from '../../glass/Lens'
import { followHeight } from '../../glass/spring'
import { CalendarIcon, PersonIcon } from '../../ui/icons'
import { BigMoney } from '../carteira/BigMoney'
import { joinNames } from '../carteira/walletView'
import { PixLine } from './PixLine'
import { sharedFinance, sharedMonth } from './sharedFinance'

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

function OneOwner({ view }: { readonly view: SharedView }) {
  const pane = useRef<HTMLDivElement>(null)
  useEffect(() => followHeight(pane.current), [])
  const today = currentMonth()
  const finance = sharedFinance(view, today)
  // Every month still open up to today, the oldest first.
  const open = finance.months
    .filter((item) => item.ref <= today)
    .map((item) => ({ ref: item.ref, ...sharedMonth(view, finance, item.ref) }))
    .filter((month) => month.due > 0)
  const names = open.map((month) => `${view.ownerId}:${month.ref}`)
  const [away, setAway] = useState(readAway)
  const folded = open.length > 0 && names.every((name) => away.includes(name))
  const fold = (next: boolean) => {
    const others = away.filter((name) => !name.startsWith(`${view.ownerId}:`))
    const list = next ? [...others, ...names] : others
    setAway(list)
    saveAway(list)
  }
  const due = sumMoney(open.map((month) => month.due))
  const title = `${due > 0 ? 'Você deve' : 'Tudo pago'} ao ${view.ownerName}`
  const see = (month?: Month) =>
    `/compartilhado?de=${view.ownerId}${month ? `&mes=${month}` : ''}`

  if (folded || !open.length)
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
                  ao {view.ownerName}
                  {open.length > 0 &&
                    `, ${joinNames(open.map(({ ref }) => monthShort(ref).slice(0, 3)))}`}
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
            <h3>{title}</h3>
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
          {view.pixKey && (
            <ul className="owed-pix">
              <PixLine view={view} />
            </ul>
          )}
        </div>
        <ul className="owed-in">
          {open.map(({ ref, due: left, cards }) => (
            <li key={ref}>
              <span className="day" aria-hidden="true">
                <CalendarIcon />
              </span>
              <span className="line-text">
                <b>{monthName(ref)}</b>
                <small>
                  {cards.length > 1
                    ? `em ${cards.length} cartões`
                    : cards[0]
                      ? `no ${cards[0].card.name}`
                      : 'fora dos cartões'}
                </small>
              </span>
              <span className="line-value">{formatMoney(left)}</span>
              <Link
                className="row-button"
                aria-label={`Ver ${monthName(ref).toLowerCase()} do ${view.ownerName}`}
                to={see(ref)}
              >
                Ver
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
