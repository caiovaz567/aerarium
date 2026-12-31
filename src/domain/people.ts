/** Whose a purchase is: "me", "other" (the Pai) or a person's id. */
export type Who = string
export const ME: Who = 'me'
export const OTHER: Who = 'other'

interface Owned {
  readonly forOther?: boolean
  readonly personId?: string | null
}

export const whoOf = (row: Owned): Who =>
  row.personId ?? (row.forOther ? OTHER : ME)

export const whoFields = (who: Who) => ({
  forOther: who === OTHER,
  personId: who === ME || who === OTHER ? null : who,
})

/** Neither the other person's nor anyone else's. */
export const isOwners = (row: Owned) => !row.forOther && !row.personId

/**
 * A bill that is money gone from the owner: every one of theirs, and a Pix made
 * for someone while it has not been sent back.
 */
export const isOut = (bill: Owned & { readonly paidBackOn?: string | null }) =>
  isOwners(bill) || !bill.paidBackOn

/** What the person typed, as usernames are stored: "@Caio " is "caio". */
export const cleanUsername = (value: string) =>
  value.trim().replace(/^@+/, '').toLowerCase()

/** What is wrong with a username (already clean), or null. */
export function usernameProblem(username: string): string | null {
  if (username.length < 3 || username.length > 20)
    return 'O usuário precisa ter de 3 a 20 letras.'
  if (!/^[a-z0-9_]+(\.[a-z0-9_]+)*$/.test(username))
    return 'Usa só letras sem acento, números, _ e ponto no meio do nome.'
  return null
}

export type PersonInput =
  | { readonly kind: 'name'; readonly name: string }
  | { readonly kind: 'username'; readonly username: string }
  | { readonly kind: 'problem'; readonly problem: string }

/** The "Adicionar pessoa" field: with @ it is a username, else a name. */
export function readPersonInput(value: string): PersonInput {
  if (value.trim().startsWith('@')) {
    const username = cleanUsername(value)
    const problem = usernameProblem(username)
    return problem
      ? { kind: 'problem', problem }
      : { kind: 'username', username }
  }
  const problem = personNameProblem(value)
  return problem
    ? { kind: 'problem', problem }
    : { kind: 'name', name: value.trim() }
}

/** What is wrong with a person's name, or null. */
export function personNameProblem(name: string): string | null {
  const clean = name.trim()
  if (!clean) return 'Coloca o nome da pessoa.'
  return clean.length > 30 ? 'O nome pode ter até 30 letras.' : null
}
