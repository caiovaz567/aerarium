import { useQueryClient } from '@tanstack/react-query'
import { financeKey } from '../../data/finance'
import { peopleKey, removePerson } from '../../data/people'
import { useUserId } from '../../data/useFinance'
import { useToast } from '../../ui/toastContext'

/**
 * Takes someone out of the list. The database refuses while purchases or
 * payments are still theirs, and the person is told what to change first.
 */
export function useRemovePerson() {
  const userId = useUserId()
  const client = useQueryClient()
  const toast = useToast()
  return (
    person: { readonly id: string; readonly name: string },
    after?: () => void,
  ) =>
    void removePerson(person.id)
      .then((removed) => {
        if (!removed)
          return toast(
            'Essa pessoa tem compras marcadas ou pagamentos lançados. Troca o "De quem" ou apaga eles antes.',
          )
        void client.invalidateQueries({ queryKey: peopleKey(userId) })
        void client.invalidateQueries({ queryKey: financeKey(userId) })
        toast(`${person.name} saiu da sua lista`)
        after?.()
      })
      .catch(() =>
        toast('Não consegui salvar. Confere a internet e tenta de novo.'),
      )
}
