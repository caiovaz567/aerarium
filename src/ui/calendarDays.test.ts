import { describe, expect, it } from 'vitest'
import { isoDate, month } from '../domain/months'
import { addDays, dayForKey, monthWeeks, sameDayIn } from './calendarDays'

describe('dias do calendário', () => {
  it('sempre seis semanas, começando no domingo', () => {
    for (const ref of ['2026-02', '2026-09', '2028-02']) {
      const weeks = monthWeeks(month(ref))
      expect(weeks).toHaveLength(6)
      expect(weeks.every((week) => week.length === 7)).toBe(true)
      expect(new Date(`${weeks[0]![0]}T00:00:00Z`).getUTCDay()).toBe(0)
      expect(weeks.flat()).toContain(`${ref}-01`)
    }
    // September 2026 starts on a Tuesday.
    expect(monthWeeks(month('2026-09'))[0]).toEqual([
      '2026-08-30',
      '2026-08-31',
      '2026-09-01',
      '2026-09-02',
      '2026-09-03',
      '2026-09-04',
      '2026-09-05',
    ])
  })

  it('atravessa mês e ano, e respeita mês curto', () => {
    expect(addDays(isoDate('2026-12-31'), 1)).toBe('2027-01-01')
    expect(addDays(isoDate('2028-03-01'), -1)).toBe('2028-02-29')
    expect(sameDayIn(isoDate('2026-01-31'), month('2026-02'))).toBe(
      '2026-02-28',
    )
  })

  it.each([
    ['ArrowLeft', '2026-09-14'],
    ['ArrowRight', '2026-09-16'],
    ['ArrowUp', '2026-09-08'],
    ['ArrowDown', '2026-09-22'],
    ['PageUp', '2026-08-15'],
    ['PageDown', '2026-10-15'],
    ['a', null],
  ])('a tecla %s vai pra %s', (key, day) => {
    expect(dayForKey(key, isoDate('2026-09-15'))).toBe(day)
  })
})
