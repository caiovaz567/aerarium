import { useQuery } from '@tanstack/react-query'
import { useState, type ReactNode, useId } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useAuth } from '../../app/authContext'
import { useLook } from '../../app/look'
import { PrivacyText } from '../privacidade/PrivacyText'
import { Modal } from '../../ui/Modal'
import { RowEnd } from '../../ui/RowEnd'
import { useWallet } from '../../app/useWallet'
import { downloadMyData } from '../../data/account'
import { authErrorFromUrl, linkGoogle, signOut } from '../../data/auth'
import { mcpEnabled } from '../../data/mcpTokens'
import { useFinance } from '../../data/useFinance'
import { CategoryBadge } from '../../ui/CategoryBadge'
import {
  DownloadIcon,
  FileIcon,
  GoogleIcon,
  LockIcon,
  LogoutIcon,
  SheetIcon,
  TagIcon,
  KeyIcon,
  ShieldIcon,
  TrashIcon,
  PeopleIcon,
} from '../../ui/icons'
import { useToast } from '../../ui/toastContext'
import { BankSection } from '../banco/BankSection'
import { useBankEnabled } from '../banco/useBank'
import { ExcelButton } from '../exportar/ExcelButton'
import { CategoriesModal } from './CategoriesModal'
import { DeleteAccountModal } from './DeleteAccountModal'
import { LookSection } from './LookSection'
import { McpTokensModal } from './McpTokensModal'
import { BlockLens } from '../../glass/Lens'

type Tone = 'accent' | 'pos' | 'neg' | 'muted' | 'google'

/** A group of settings in the wallet's dialog: its name, then its rows. */
function Group({
  name,
  children,
}: {
  readonly name: string
  readonly children: ReactNode
}) {
  const id = useId()
  return (
    <section aria-labelledby={id}>
      <h3 id={id} className="settings-label">
        {name}
      </h3>
      <ul className="settings-card">{children}</ul>
    </section>
  )
}

/** One line of a settings card: colored icon, title, short explanation. */
function Row({
  icon,
  tone,
  title,
  detail,
  end,
}: {
  readonly icon: ReactNode
  readonly tone: Tone
  readonly title: ReactNode
  readonly detail?: ReactNode
  readonly end?: ReactNode
}) {
  return (
    <>
      <span className={`settings-icon ${tone}`} aria-hidden="true">
        {icon}
      </span>
      <span className="settings-text">
        <b>{title}</b>
        {detail && <small>{detail}</small>}
      </span>
      {end}
    </>
  )
}

/**
 * Ajustes: the account on top, then tabs:
 * Geral (categories, your data), Bancos (Open Finance owner only) and Conta (ways in, this device, deleting apart in red). One icon color per
 * card.
 */
export function SettingsPage() {
  const { glass } = useLook()
  const wallet = useWallet()
  const auth = useAuth()
  const toast = useToast()
  // Coming back from Google with a refusal (for example, already linked elsewhere).
  const [error, setError] = useState(
    () => authErrorFromUrl(window.location.href) ?? '',
  )
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [tokens, setTokens] = useState(false)
  const [privacy, setPrivacy] = useState(false)
  const [editingCategories, setEditingCategories] = useState(false)
  const finance = useFinance().data
  const user = auth.status === 'signed-in' ? auth.session.user : null
  const identities = user?.identities ?? []
  const google = identities.find((item) => item.provider === 'google')
  const googleEmail = google?.identity_data?.email
    ? String(google.identity_data.email)
    : null
  const hasPassword = identities.some((item) => item.provider === 'email')
  const categories = finance?.categories ?? []
  // Tabs: Geral, Bancos (Open Finance owner only), Conta. The tab is in the address, so it can be opened directly.
  const bankEnabled = useBankEnabled()
  // Acesso por IA: the owner only. Anyone else, or no answer: not there.
  const aiEnabled = useQuery({
    queryKey: ['mcp-enabled', user?.id],
    queryFn: mcpEnabled,
    enabled: Boolean(user),
    retry: false,
    staleTime: Infinity,
  }).data
  const [params] = useSearchParams()
  const tabs: [string, string][] = [
    ['geral', 'Geral'],
    ...(bankEnabled ? ([['bancos', 'Bancos']] as [string, string][]) : []),
    ['conta', 'Conta'],
  ]
  const asked = params.get('aba')
  const tab = tabs.some(([key]) => key === asked) ? asked! : 'geral'

  const run = async (task: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try {
      await task()
    } catch (reason) {
      setError((reason as Error).message)
      setBusy(false)
    }
  }

  const download = async () => {
    setBusy(true)
    setError('')
    try {
      await downloadMyData(user!)
      toast('Seus dados foram baixados')
    } catch {
      setError('Não consegui baixar seus dados. Confere a internet.')
    } finally {
      setBusy(false)
    }
  }

  const visual = <LookSection />
  const categoriesItem = (
    <li>
      <button
        type="button"
        className="settings-row action"
        aria-label="Editar categorias"
        disabled={!finance}
        onClick={() => setEditingCategories(true)}
      >
        {glass ? (
          <span className="settings-icon accent" aria-hidden="true">
            <TagIcon />
          </span>
        ) : (
          <span className="settings-stack" aria-hidden="true">
            {categories.slice(0, 5).map((item) => (
              <CategoryBadge key={item.id} category={item} shape="round" />
            ))}
          </span>
        )}
        <span className="settings-text">
          <b>{glass ? 'Categorias' : 'Editar categorias'}</b>
          <small>
            {!finance
              ? 'Carregando…'
              : categories.length === 1
                ? '1 categoria'
                : `${categories.length} categorias`}
          </small>
        </span>
        <RowEnd word="Editar" />
      </button>
    </li>
  )
  const categoriesRow = (
    <section aria-labelledby="ajustes-categorias">
      <h3 id="ajustes-categorias" className="settings-label">
        Categorias
      </h3>
      <ul className="settings-card">{categoriesItem}</ul>
    </section>
  )
  const peopleItem = (
    <li>
      <Link className="settings-row action" to="/pessoas">
        <Row
          icon={<PeopleIcon />}
          tone="accent"
          title="Pessoas"
          detail="Seu usuário, convites e quem usa seus cartões"
          end={<RowEnd word="Abrir" />}
        />
      </Link>
    </li>
  )
  const peopleRow = (
    <section aria-labelledby="ajustes-pessoas-link">
      <h3 id="ajustes-pessoas-link" className="settings-label">
        Compartilhar
      </h3>
      <ul className="settings-card">{peopleItem}</ul>
    </section>
  )
  const downloadRow = (
    <li>
      <button
        type="button"
        className="settings-row action"
        aria-label={glass ? 'Baixar arquivo completo' : 'Baixar meus dados'}
        disabled={busy}
        onClick={download}
      >
        <Row
          icon={glass ? <FileIcon /> : <DownloadIcon />}
          tone="muted"
          title={glass ? 'Arquivo completo' : 'Baixar meus dados'}
          detail="Uma cópia de tudo, num arquivo JSON"
          end={<RowEnd word="Baixar" icon={<DownloadIcon />} />}
        />
      </button>
    </li>
  )
  const privacyText = (
    <Row
      icon={<ShieldIcon />}
      tone="muted"
      title="Política de privacidade"
      detail="O que o app guarda e onde"
      end={<RowEnd word="Ler" />}
    />
  )
  const privacyRow = (
    <li>
      {glass ? (
        // Over Ajustes, not a page of its own to come back from.
        <button
          type="button"
          className="settings-row action"
          aria-label="Política de privacidade"
          onClick={() => setPrivacy(true)}
        >
          {privacyText}
        </button>
      ) : (
        <Link
          className="settings-row action"
          to="/privacidade"
          aria-label="Política de privacidade"
        >
          {privacyText}
        </Link>
      )}
    </li>
  )
  const data = (
    <section aria-labelledby="ajustes-dados">
      <h3 id="ajustes-dados" className="settings-label">
        Seus dados
      </h3>
      <ul className="settings-card">
        {downloadRow}
        {privacyRow}
      </ul>
    </section>
  )
  const wayRows = (
    <>
      {hasPassword && (
        <li className="settings-row">
          <Row
            icon={<LockIcon />}
            tone="muted"
            title="E-mail e senha"
            detail="Ativo"
          />
        </li>
      )}
      <li className="settings-row">
        <Row
          icon={<GoogleIcon />}
          tone="google"
          title="Google"
          detail={googleEmail ?? (google ? 'Conectado' : 'Não conectado')}
          end={
            !google && (
              <button
                type="button"
                className="btn small"
                aria-label="Conectar conta Google"
                disabled={busy}
                onClick={() => run(linkGoogle)}
              >
                Conectar
              </button>
            )
          }
        />
      </li>
    </>
  )
  const ways = (
    <section aria-labelledby="ajustes-entrar">
      <h3 id="ajustes-entrar" className="settings-label">
        Formas de entrar
      </h3>
      <ul className="settings-card">{wayRows}</ul>
    </section>
  )
  const aiRow = aiEnabled && (
    <>
      <li>
        <button
          type="button"
          className="settings-row action"
          onClick={() => setTokens(true)}
        >
          <Row
            icon={glass ? <KeyIcon /> : <ShieldIcon />}
            tone={glass ? 'muted' : 'accent'}
            title="Acesso por IA"
            detail="Criar e revogar tokens MCP"
            end={<RowEnd word="Abrir" />}
          />
        </button>
      </li>
    </>
  )
  const integrations = aiEnabled && (
    <section aria-labelledby="ajustes-integracoes">
      <h3 id="ajustes-integracoes" className="settings-label">
        Integrações
      </h3>
      <ul className="settings-card">{aiRow}</ul>
    </section>
  )
  const leaveRow = (
    <>
      <li>
        <button
          type="button"
          className="settings-row action"
          aria-label="Sair"
          disabled={busy}
          onClick={() => run(signOut)}
        >
          <Row
            icon={<LogoutIcon />}
            tone="muted"
            title={glass ? 'Neste aparelho' : 'Sair'}
            detail="Sai só deste aparelho"
            end={<RowEnd word="Sair" arrow={false} />}
          />
        </button>
      </li>
    </>
  )
  const leave = (
    <section aria-labelledby="ajustes-sair">
      <h3 id="ajustes-sair" className="settings-label">
        Neste aparelho
      </h3>
      <ul className="settings-card">{leaveRow}</ul>
    </section>
  )
  const danger = (
    <section aria-labelledby="ajustes-perigo">
      <h3 id="ajustes-perigo" className="settings-label">
        Cuidado
      </h3>
      <ul className="settings-card danger">
        <li>
          <button
            type="button"
            className="settings-row action"
            aria-label="Apagar minha conta e meus dados"
            disabled={busy}
            onClick={() => setDeleting(true)}
          >
            <Row
              icon={<TrashIcon />}
              tone="neg"
              title={
                glass
                  ? 'Minha conta e dados'
                  : 'Apagar minha conta e meus dados'
              }
              detail="Apaga tudo, sem volta"
              end={<RowEnd word="Apagar" danger />}
            />
          </button>
        </li>
      </ul>
    </section>
  )
  const banks = finance && <BankSection finance={finance} />
  // The glass looks group by what one goes there for: what leaves the app, then
  // the account, where signing out comes right before deleting everything.
  const dataRows = (
    <>
      {downloadRow}
      {aiRow}
      {privacyRow}
    </>
  )
  const dialogs = (
    <>
      <p className="form-error" role="alert">
        {error}
      </p>

      {editingCategories && finance && (
        <CategoriesModal
          finance={finance}
          onClose={() => setEditingCategories(false)}
        />
      )}
      {privacy && (
        <Modal title="Privacidade" onClose={() => setPrivacy(false)}>
          <div className="privacy-text">
            <PrivacyText />
          </div>
        </Modal>
      )}
      {deleting && <DeleteAccountModal onClose={() => setDeleting(false)} />}
      {tokens && aiEnabled && user && (
        <McpTokensModal
          key={user.id}
          userId={user.id}
          onClose={() => setTokens(false)}
        />
      )}
    </>
  )

  if (wallet)
    return (
      <div className="settings grouped even">
        <p className="settings-me">
          <small>Conectado como</small>
          <b>{user?.email}</b>
        </p>
        {visual}
        <Group name="Organizar">
          {categoriesItem}
          {peopleItem}
        </Group>
        {bankEnabled && banks}
        <Group name="Dados e acessos">
          <li>
            <div className="settings-row excel-row">
              <span className="settings-icon muted" aria-hidden="true">
                <SheetIcon />
              </span>
              <span className="settings-text">
                <b>Planilha do Excel</b>
                <small>Meses e cartões em abas</small>
              </span>
              <ExcelButton label="Baixar" />
            </div>
          </li>
          {dataRows}
        </Group>
        <Group name="Conta">
          {wayRows}
          {leaveRow}
        </Group>
        {/* Alone, so it is never tapped by mistake. */}
        {danger}
        {dialogs}
      </div>
    )

  return (
    <div className="settings">
      <h2 className="settings-title">Ajustes</h2>

      {/* Wide screen: account and tabs in a column, the tab beside them. */}
      <div className="settings-layout">
        <div className="settings-side">
          <BlockLens />
          {/* Wide screen only: both columns start with a label. */}
          <h3 className="settings-label side-label" aria-hidden="true">
            Sua conta
          </h3>
          <div className="settings-account">
            <span className="settings-avatar" aria-hidden="true">
              {(user?.email ?? '?').charAt(0).toUpperCase()}
            </span>
            <span className="settings-text">
              <small>Conectado como</small>
              <b>{user?.email}</b>
            </span>
          </div>

          <nav className="settings-tabs" aria-label="Partes dos ajustes">
            {tabs.map(([key, label]) => (
              <Link
                key={key}
                to={key === 'geral' ? '/config' : `/config?aba=${key}`}
                aria-current={tab === key ? 'page' : undefined}
                replace
              >
                {label}
              </Link>
            ))}
          </nav>
        </div>

        <div className="settings-body">
          <BlockLens />
          {tab === 'geral' && (
            <>
              {visual}
              {glass ? (
                <Group name="Organizar">
                  {categoriesItem}
                  {peopleItem}
                </Group>
              ) : (
                <>
                  {categoriesRow}
                  {peopleRow}
                </>
              )}
              {!glass && data}
            </>
          )}
          {tab === 'bancos' && banks}
          {tab === 'conta' && (
            <>
              {glass ? (
                <>
                  <section aria-labelledby="ajustes-dados">
                    <h3 id="ajustes-dados" className="settings-label">
                      Dados e acessos
                    </h3>
                    <ul className="settings-card">{dataRows}</ul>
                  </section>
                  <section aria-labelledby="ajustes-entrar">
                    <h3 id="ajustes-entrar" className="settings-label">
                      Entrar e sair
                    </h3>
                    <ul className="settings-card">
                      {wayRows}
                      {leaveRow}
                    </ul>
                  </section>
                </>
              ) : (
                <>
                  {ways}
                  {integrations}
                  {leave}
                </>
              )}
              {danger}
            </>
          )}
        </div>
      </div>
      {dialogs}
    </div>
  )
}
