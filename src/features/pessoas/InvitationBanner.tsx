import { useQueryClient } from '@tanstack/react-query'
import { useLook } from '../../app/look'
import {
  answerInvitation,
  invitationsKey,
  useInvitations,
} from '../../data/people'
import { useUserId } from '../../data/useFinance'
import { sharedKey } from '../../data/useShared'
import { Lens } from '../../glass/Lens'
import { ArmedButton } from '../../ui/controls'
import { useToast } from '../../ui/toastContext'

/** The next invitation waiting for an answer, answered right here. */
export function InvitationBanner() {
  const { glass } = useLook()
  const userId = useUserId()
  const client = useQueryClient()
  const toast = useToast()
  const invitation = useInvitations().data?.find((item) => !item.accepted)
  if (!invitation) return null

  const answer = (accept: boolean, done: string) => {
    void answerInvitation(invitation.personId, accept)
      .then(() => {
        void client.invalidateQueries({ queryKey: invitationsKey(userId) })
        void client.invalidateQueries({ queryKey: sharedKey(userId) })
        toast(done)
      })
      .catch(() =>
        toast('Não consegui salvar. Confere a internet e tenta de novo.'),
      )
  }

  const decline = () => answer(false, 'Convite recusado')
  const accept = () =>
    answer(true, `Você aceitou o convite de ${invitation.fromName}`)
  if (glass)
    return (
      <section className="glass wallet-pane look-tip" aria-label="Convite">
        <Lens />
        <p>
          <b>{invitation.fromName} quer te adicionar</b>
          Aceitando, você vê as compras que essa pessoa marcar como suas.
        </p>
        <div>
          <ArmedButton className="btn ghost" onConfirm={decline}>
            Recusar
          </ArmedButton>
          <button type="button" className="btn primary" onClick={accept}>
            Aceitar
          </button>
        </div>
      </section>
    )

  return (
    <section className="invite-banner" aria-label="Convite">
      <p>
        <b>{invitation.fromName} quer te adicionar.</b> Aceitando, você vê as
        compras que essa pessoa marcar como suas.
      </p>
      <div className="invite-actions">
        <ArmedButton className="link-button" onConfirm={decline}>
          Recusar
        </ArmedButton>
        <button type="button" className="btn primary small" onClick={accept}>
          Aceitar
        </button>
      </div>
    </section>
  )
}
