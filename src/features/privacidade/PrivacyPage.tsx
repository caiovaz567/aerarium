import { useEffect } from 'react'
import { Link, useNavigate } from 'react-router'
import { useLook } from '../../app/look'
import { Scenery } from '../../glass/Lens'
import { Brand } from '../../ui/Brand'
import { Modal } from '../../ui/Modal'
import { PrivacyText } from './PrivacyText'

/** Short privacy policy, open to anyone (no login). */
export function PrivacyPage() {
  const { glass } = useLook()
  const navigate = useNavigate()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [])
  if (glass)
    return (
      <>
        <Scenery />
        <Modal title="Privacidade" onClose={() => void navigate('/')}>
          <div className="privacy-text">
            <PrivacyText />
          </div>
        </Modal>
      </>
    )
  return (
    <main className="privacy">
      <div className="privacy-card">
        <Brand />
        <h2>Privacidade</h2>
        <PrivacyText />
        <Link className="btn ghost" to="/">
          Voltar pro app
        </Link>
      </div>
    </main>
  )
}
