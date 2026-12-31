import {
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import {
  addMonths,
  brazilianDate,
  isoDate,
  monthLabel,
  monthOf,
  type ISODate,
} from '../domain/months'
import { instantToSaoPaulo } from '../domain/timeline'
import { dayForKey, monthWeeks, sameDayIn } from './calendarDays'
import { ChevronLeftIcon, ChevronRightIcon } from './icons'

const WEEK = [
  ['D', 'domingo'],
  ['S', 'segunda'],
  ['T', 'terça'],
  ['Q', 'quarta'],
  ['Q', 'quinta'],
  ['S', 'sexta'],
  ['S', 'sábado'],
] as const
const two = (value: number) => String(value).padStart(2, '0')
const HOURS = Array.from({ length: 24 }, (_, index) => two(index))
const MINUTES = Array.from({ length: 60 }, (_, index) => two(index))
/** Air between the field, the calendar and the edges of the screen. */
const AIR = 8

/** Under the field, or wherever it fits whole on the screen. */
function placeUnder(field: HTMLElement, node: HTMLElement) {
  const from = field.getBoundingClientRect()
  const height = window.visualViewport?.height ?? window.innerHeight
  const below = from.bottom + AIR
  const above = from.top - AIR - node.offsetHeight
  const top =
    below + node.offsetHeight + AIR <= height
      ? below
      : above >= AIR
        ? above
        : height - node.offsetHeight - AIR
  const left = Math.min(
    from.right - node.offsetWidth,
    window.innerWidth - node.offsetWidth - AIR,
  )
  node.style.top = `${Math.max(AIR, top)}px`
  node.style.left = `${Math.max(AIR, left)}px`
}

/**
 * A date field in the glass looks: it reads the Brazilian way and opens our own
 * calendar, in Portuguese and 24 hours, instead of the browser's.
 */
export function GlassDate({
  id,
  time,
  value,
  onChange,
  empty,
  required,
  describedBy,
}: {
  readonly id: string
  /** With the hour ("2026-09-26T14:30"); without it, only the day. */
  readonly time: boolean
  readonly value: string
  readonly onChange: (value: string) => void
  readonly empty: string
  readonly required: boolean
  readonly describedBy?: string | undefined
}) {
  const field = useRef<HTMLButtonElement>(null)
  const sheet = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  return (
    <div className="date-input">
      <button
        type="button"
        id={id}
        ref={field}
        className="date-button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-describedby={describedBy}
        onClick={() => sheet.current?.togglePopover()}
      >
        <span className={value ? 'date-text' : 'date-text empty'}>
          {value ? brazilianDate(value) : empty}
        </span>
      </button>
      <div
        ref={sheet}
        popover="auto"
        className="datebook"
        role="dialog"
        aria-label="Calendário"
        onToggle={(event) => setOpen(event.newState === 'open')}
      >
        {open && (
          <Calendar
            field={field}
            sheet={sheet}
            time={time}
            value={value}
            required={required}
            onChange={onChange}
          />
        )}
      </div>
    </div>
  )
}

function Calendar({
  field,
  sheet,
  time,
  value,
  required,
  onChange,
}: {
  readonly field: React.RefObject<HTMLButtonElement | null>
  readonly sheet: React.RefObject<HTMLDivElement | null>
  readonly time: boolean
  readonly value: string
  readonly required: boolean
  readonly onChange: (value: string) => void
}) {
  const [now] = useState(() => instantToSaoPaulo(new Date()))
  const today = isoDate(now.slice(0, 10))
  const chosen = value ? isoDate(value.slice(0, 10)) : null
  const [hour, minute] = (value.slice(11) || now.slice(11)).split(':')
  /** The day the arrow keys are on; its month is the one shown. */
  const [at, setAt] = useState<ISODate>(chosen ?? today)
  const month = monthOf(at)
  const byKey = useRef(true)

  useLayoutEffect(() => {
    const place = () => placeUnder(field.current!, sheet.current!)
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [field, sheet])

  useLayoutEffect(() => {
    if (byKey.current)
      sheet
        .current!.querySelector<HTMLElement>('[data-at]')
        ?.focus({ preventScroll: true })
    byKey.current = false
  }, [at, sheet])

  const close = () => {
    sheet.current?.hidePopover()
    field.current?.focus({ preventScroll: true })
  }
  const write = (day: ISODate, clock = `${hour}:${minute}`) =>
    onChange(time ? `${day}T${clock}` : day)
  const pick = (day: ISODate) => {
    write(day)
    setAt(day)
    // With an hour there may be more to choose; a day alone is all there is.
    if (!time) close()
  }
  const onKey = (event: ReactKeyboardEvent) => {
    const next = dayForKey(event.key, at)
    if (!next) return
    event.preventDefault()
    byKey.current = true
    setAt(next)
  }

  return (
    <>
      <div className="datebook-head">
        <b aria-live="polite">{monthLabel(month)}</b>
        <button
          type="button"
          aria-label="Mês anterior"
          onClick={() => setAt(sameDayIn(at, addMonths(month, -1)))}
        >
          <ChevronLeftIcon />
        </button>
        <button
          type="button"
          aria-label="Próximo mês"
          onClick={() => setAt(sameDayIn(at, addMonths(month, 1)))}
        >
          <ChevronRightIcon />
        </button>
      </div>
      <div className="datebook-days" onKeyDown={onKey}>
        {WEEK.map(([letter, name]) => (
          <small key={name} aria-hidden="true">
            {letter}
          </small>
        ))}
        {monthWeeks(month)
          .flat()
          .map((day) => (
            <button
              type="button"
              key={day}
              className={monthOf(day) === month ? '' : 'other'}
              data-at={day === at || undefined}
              data-today={day === today || undefined}
              tabIndex={day === at ? 0 : -1}
              aria-label={brazilianDate(day)}
              aria-pressed={day === chosen}
              onClick={() => pick(day)}
            >
              {Number(day.slice(8))}
            </button>
          ))}
      </div>
      {time && (
        <div className="datebook-time">
          <span>Hora</span>
          <select
            aria-label="Hora"
            value={hour}
            onChange={(event) =>
              write(chosen ?? at, `${event.target.value}:${minute}`)
            }
          >
            {HOURS.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
          <b>:</b>
          <select
            aria-label="Minutos"
            value={minute}
            onChange={(event) =>
              write(chosen ?? at, `${hour}:${event.target.value}`)
            }
          >
            {MINUTES.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </div>
      )}
      <div className="datebook-foot">
        {!required && value && (
          <button
            type="button"
            className="row-button"
            onClick={() => {
              onChange('')
              close()
            }}
          >
            Limpar
          </button>
        )}
        <button
          type="button"
          className="row-button"
          onClick={() => {
            onChange(time ? now : today)
            setAt(today)
            if (!time) close()
          }}
        >
          {time ? 'Agora' : 'Hoje'}
        </button>
        {time && (
          <button type="button" className="row-button go" onClick={close}>
            Pronto
          </button>
        )}
      </div>
    </>
  )
}
