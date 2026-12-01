import { useNavigate } from 'react-router'
import type { Finance } from '../../data/finance'
import { usePeople } from '../../data/people'
import { ArmedButton } from '../../ui/controls'
import { OtherPersonRows } from './OtherPersonRows'
import { useRemovePerson } from './useRemovePerson'

function RemovePerson({
  person,
}: {
  readonly person: { readonly id: string; readonly name: string }
}) {
  const navigate = useNavigate()
  const remove = useRemovePerson()
  const username = usePeople().data?.find(
    (item) => item.id === person.id,
  )?.username
  return (
    <li className="settings-row share-row">
      <span className="settings-text">
        <b>{username ? `@${username}` : person.name}</b>
        <small>{username ? 'Vê só as compras marcadas.' : 'Só você vê.'}</small>
        <span className="share-actions">
          <ArmedButton
            className="link-button"
            onConfirm={() => remove(person, () => void navigate('/pessoas'))}
          >
            Remover da lista
          </ArmedButton>
        </span>
      </span>
    </li>
  )
}

/** Under a person's month: what can be changed about them. */
export function PersonOptions({
  finance,
  person,
}: {
  readonly finance: Finance
  /** Someone in the list; without it, the other person. */
  readonly person?: { readonly id: string; readonly name: string }
}) {
  return (
    <section className="person-options" aria-label="Opções da pessoa">
      <ul className="settings-card">
        {person ? (
          <RemovePerson person={person} />
        ) : (
          <OtherPersonRows finance={finance} />
        )}
      </ul>
    </section>
  )
}
