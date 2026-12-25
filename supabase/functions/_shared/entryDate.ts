// The day of a launch made through the MCP. No imports: tested by Vitest.

const YEARS_BACK = 2
const MONTHS_AHEAD = 1

/** The day moved by whole months; past the end of a month, its last day. */
function shift(day: string, months: number) {
  const [year, month, date] = day.split('-').map(Number)
  const last = new Date(Date.UTC(year, month + months, 0)).getUTCDate()
  return new Date(Date.UTC(year, month - 1 + months, Math.min(date, last)))
    .toISOString()
    .slice(0, 10)
}

/** What is wrong with a date sent by the assistant, or null when it is fine. */
export function dateProblem(value: string, today: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value))
    return 'Data inválida. Use AAAA-MM-DD, como 2026-12-03.'
  const parsed = new Date(value + 'T00:00:00Z')
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== value
  )
    return `A data ${value} não existe no calendário.`
  const first = shift(today, -12 * YEARS_BACK)
  const last = shift(today, MONTHS_AHEAD)
  if (value < first || value > last)
    return `Data fora do intervalo permitido: de ${first} a ${last}.`
  return null
}
