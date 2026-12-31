import { useQueryClient } from '@tanstack/react-query'
import { financeKey } from '../../data/finance'
import { currentMonth } from '../../app/paths'
import { formatMoney } from '../../domain/money'
import { monthName } from '../../domain/months'
import { personMonths } from '../carteira/walletView'
import {
  archivePerson,
  peopleKey,
  removePerson,
  removePersonPayments,
} from '../../data/people'
import { useFinance, useUserId } from '../../data/useFinance'
import { useToast } from '../../ui/toastContext'

const NOT_SAVED = 'Não consegui salvar. Confere a internet e tenta de novo.'

/**
 * Takes someone out of the list, once they owe nothing in any month, the ones
 * ahead too; else it says what is left. What they bought stays theirs in the
 * past months. Someone with nothing bought is simply deleted, with what they
 * sent back ("pagou"), which only told how much they still owed.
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
    if (!finance) return toast(NOT_SAVED)
    const bought =
      finance.expenses.some(theirs) ||
      finance.plans.some(theirs) ||
      finance.bills.some(theirs)
    const left = personMonths(finance, person.id, currentMonth()).months.filter(
      (item) => item.due > 0,
    )
    if (left[0])
      return toast(
        `${person.name} ainda te deve ${formatMoney(left[0].due)} em ${monthName(left[0].ref)}${left.length > 1 ? ' e em outros meses' : ''}`,
      )
    const paid = finance.incomes.some(theirs)
    void (async () => {
      if (bought) await archivePerson(person.id)
      else {
        if (paid) await removePersonPayments(person.id)
        // Something bought that this app has not loaded yet.
        if (!(await removePerson(person.id))) await archivePerson(person.id)
      }
      void client.invalidateQueries({ queryKey: peopleKey(userId) })
      void client.invalidateQueries({ queryKey: financeKey(userId) })
      toast(`${person.name} saiu da sua lista`)
      after?.()
    })().catch(() => toast(NOT_SAVED))
  }
}
