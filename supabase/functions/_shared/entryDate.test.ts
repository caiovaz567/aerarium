import { describe, expect, it } from 'vitest'
import { dateProblem } from './entryDate'

const today = '2026-12-25'

describe('data de um lançamento pelo MCP', () => {
  it.each(['2026-12-25', '2026-12-03', '2024-12-25', '2027-01-25'])(
    '%s vale',
    (value) => expect(dateProblem(value, today)).toBeNull(),
  )
  it('29 de fevereiro só em ano bissexto', () => {
    expect(dateProblem('2028-02-29', '2028-03-10')).toBeNull()
    expect(dateProblem('2026-02-29', today)).toMatch(/não existe/)
  })
  it.each(['03/12/2026', '2026-12-3', '', '2026-12-03T10:00', ' 2026-12-03'])(
    '"%s" tem formato errado',
    (value) => expect(dateProblem(value, today)).toMatch(/AAAA-MM-DD/),
  )
  it.each(['2026-13-01', '2026-11-31', '2026-00-10', '2026-12-00'])(
    '%s não existe',
    (value) => expect(dateProblem(value, today)).toMatch(/não existe/),
  )
  it.each(['2024-12-24', '2027-01-26'])('%s está fora do intervalo', (value) =>
    expect(dateProblem(value, today)).toMatch(/2024-12-25 a 2027-01-25/),
  )
  it('um mês à frente do dia 31 para no fim do mês', () => {
    expect(dateProblem('2027-02-28', '2027-01-31')).toBeNull()
    expect(dateProblem('2027-03-01', '2027-01-31')).toMatch(/2027-02-28/)
  })
})
