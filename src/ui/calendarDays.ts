import {
  addMonths,
  daysInMonth,
  isoDate,
  monthOf,
  monthStart,
  type ISODate,
  type Month,
} from '../domain/months'

const DAY = 86_400_000
const utc = (day: ISODate) => Date.parse(`${day}T00:00:00Z`)

/** The same day, some days before or after. */
export function addDays(day: ISODate, count: number): ISODate {
  return isoDate(new Date(utc(day) + count * DAY).toISOString().slice(0, 10))
}

/** The same day of another month, or its last one when it is shorter. */
export function sameDayIn(day: ISODate, month: Month): ISODate {
  const number = Math.min(Number(day.slice(8)), daysInMonth(month))
  return isoDate(`${month}-${String(number).padStart(2, '0')}`)
}

/**
 * The weeks of a month, Sunday first. Always six, with the days around it, so
 * the calendar never changes its height from one month to another.
 */
export function monthWeeks(month: Month): ISODate[][] {
  const first = monthStart(month)
  const start = addDays(first, -new Date(utc(first)).getUTCDay())
  return Array.from({ length: 6 }, (_, week) =>
    Array.from({ length: 7 }, (_, day) => addDays(start, week * 7 + day)),
  )
}

/** Where an arrow key goes from a day; null for any other key. */
export function dayForKey(key: string, day: ISODate): ISODate | null {
  switch (key) {
    case 'ArrowLeft':
      return addDays(day, -1)
    case 'ArrowRight':
      return addDays(day, 1)
    case 'ArrowUp':
      return addDays(day, -7)
    case 'ArrowDown':
      return addDays(day, 7)
    case 'PageUp':
      return sameDayIn(day, addMonths(monthOf(day), -1))
    case 'PageDown':
      return sameDayIn(day, addMonths(monthOf(day), 1))
    default:
      return null
  }
}
