import { useQueryClient } from '@tanstack/react-query'
import { financeKey } from '../../data/finance'
import {
  peopleKey,
  removePerson,
  removePersonPayments,
} from '../../data/people'
import { useFinance, useUserId } from '../../data/useFinance'
import { useToast } from '../../ui/toastContext'

const HAS_PURCHASES =
  'Essa pessoa tem compras marcadas. Troca o "De quem" delas antes.'

/**
 * Takes someone out of the list. While purchases are still theirs it says
 * what to change first; what they sent back ("pagou") goes with them, since
 * it only told how much they still owed.
 */
export function useRemovePerson() {
  const userId = useUserId()
  const client = useQueryClient()
  const toast = useToast()
  const finance = useFinance().data
  return (
    person: { readonly id: string; readonly name: string },
    after?: () => void,
  ) => {
    const theirs = (row: { readonly personId?: string | null }) =>
      row.personId === person.id
    if (finance?.expenses.some(theirs) || finance?.plans.some(theirs))
      return toast(HAS_PURCHASES)
    const paid = finance?.incomes.some(theirs)
    void (async () => {
      if (paid) await removePersonPayments(person.id)
      if (!(await removePerson(person.id))) return toast(HAS_PURCHASES)
      void client.invalidateQueries({ queryKey: peopleKey(userId) })
      void client.invalidateQueries({ queryKey: financeKey(userId) })
      toast(`${person.name} saiu da sua lista`)
      after?.()
    })().catch(() =>
      toast('Não consegui salvar. Confere a internet e tenta de novo.'),
    )
  }
}
