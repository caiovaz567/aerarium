import { useEffect, useRef, useState } from 'react'
import {
  Link,
  NavLink,
  Outlet,
  useLocation,
  useMatch,
  useNavigate,
  Route,
  Routes,
} from 'react-router'
import { categoryOps } from '../data/categoryOps'
import { useBankAutoSync } from '../features/banco/useBank'
import { useShareSync } from '../features/compartilhado/useShareSync'
import { useSharedLive } from '../data/useShared'
import { pendingReview } from '../features/banco/review'
import { ReviewModal } from '../features/banco/ReviewModal'
import type { Finance } from '../data/finance'
import { useFinance, useFinanceOp } from '../data/useFinance'
import { EditorProvider } from '../features/editar/EditorProvider'
import { useAutoDebit } from '../features/meses/useAutoDebit'
import { useMonthStart } from '../features/meses/useMonthStart'
import { ExcelButton } from '../features/exportar/ExcelButton'
import { WalletLaunch } from '../features/carteira/WalletLaunch'
import { LaunchModal } from '../features/lancar/LaunchModal'
import { SharedPage } from '../features/compartilhado/SharedPage'
import { SettingsPage } from '../features/config/SettingsPage'
import { PeoplePage } from '../features/pessoas/PeoplePage'
import { MonthsPage } from '../features/meses/MonthsPage'
import { defaultMonth } from '../features/meses/monthView'
import { Lens, Scenery } from '../glass/Lens'
import { Modal } from '../ui/Modal'
import { InvitationBanner } from '../features/pessoas/InvitationBanner'
import { watchSlidingPills } from '../ui/slidingPills'
import { useToast } from '../ui/toastContext'
import { useLook } from './look'
import { useWallet } from './useWallet'
import { currentMonth, monthPath, parseMonth } from './paths'
import { Brand } from '../ui/Brand'
import { HeaderSlotContext } from './headerSlotContext'
import { SaveNotice } from './SaveNotice'
import { ShadeButton } from './ShadeButton'
import { ThemeToggle } from './ThemeToggle'
import {
  CalendarIcon,
  CardIcon,
  GearIcon,
  PlusIcon,
  RepeatIcon,
} from '../ui/icons'
import { ProfileProvider } from './profile'
import { useSyncState } from './syncContext'
import { useOnline } from './useOnline'

const SYNC_TEXT = { ok: 'Salvo', saving: 'Salvando…', error: 'Não salvou' }

function SyncStatus() {
  const state = useSyncState()
  const online = useOnline()
  // Offline, nothing can be saved: say that instead of a stale "Salvo".
  const shown = online ? state : 'offline'
  return (
    <span className="sync" data-state={shown} role="status">
      {online ? SYNC_TEXT[state] : 'Sem internet'}
    </span>
  )
}

function Header({
  onSlot,
}: {
  readonly onSlot: (node: HTMLElement | null) => void
}) {
  const header = useRef<HTMLElement>(null)
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    const node = header.current!
    // Sticky bars sit right below the header, whatever its height.
    const measure = () =>
      document.documentElement.style.setProperty(
        '--top-h',
        `${node.offsetHeight}px`,
      )
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    const onScroll = () => setScrolled(window.scrollY > 4)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', onScroll)
    }
  }, [])

  return (
    <header ref={header} className={`app-header${scrolled ? ' scrolled' : ''}`}>
      <div className="app-header-inner">
        <Brand />
        <div className="header-slot" ref={onSlot} />
        <SyncStatus />
        <ThemeToggle />
        <ExcelButton />
        {/* On phones, Ajustes lives in the bottom bar instead. */}
        <Link
          className="icon-button header-config"
          to="/config"
          aria-label="Ajustes"
        >
          <GearIcon />
        </Link>
      </div>
    </header>
  )
}

/**
 * The first time there are no categories, create the default list and apply the
 * name suggestion once to what already exists. Once per session.
 */
function useCategorySetup(finance: Finance | undefined) {
  const run = useFinanceOp()
  const started = useRef(false)
  useEffect(() => {
    if (!finance || finance.categories.length || started.current) return
    started.current = true
    run(categoryOps.setup(finance))
  }, [finance, run])
}

/**
 * When purchases from the bank wait to be checked, "Chegou do banco" opens by
 * itself once per session; a banner in Meses reopens it.
 */
function useReview(finance: Finance | undefined) {
  const pending = finance ? pendingReview(finance).length : 0
  const [open, setOpen] = useState(false)
  const shown = useRef(false)
  useEffect(() => {
    if (!pending || shown.current) return
    shown.current = true
    setOpen(true)
  }, [pending])
  return { pending, open: open && pending > 0, setOpen }
}

/** What each page is called when it opens over the wallet. */
const PAGES = [
  { path: '/config', title: 'Ajustes', Page: SettingsPage },
  { path: '/pessoas', title: 'Pessoas', Page: PeoplePage },
  {
    path: '/compartilhado',
    title: 'Você deve',
    Page: SharedPage,
  },
] as const
const pageAt = (address: string) =>
  PAGES.find((page) => page.path === address.split('?')[0])

/**
 * Glass looks: the wallet is always there, and every other page (Ajustes,
 * Pessoas…) opens in a dialog over it. The addresses are the same.
 * A page opened from another goes on top, and the one below stays as it was.
 */
function WalletFrame({
  finance,
  notice,
  onLaunch,
}: {
  readonly finance: Finance | undefined
  readonly notice: { readonly count: number; readonly open: () => void }
  readonly onLaunch: () => void
}) {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const inMonths = useMatch('/meses/:ym')?.params.ym ?? null
  // The month stays behind a page opened over it.
  const [seen, setSeen] = useState(inMonths)
  if (inMonths && inMonths !== seen) setSeen(inMonths)
  const month =
    parseMonth(inMonths ?? seen) ??
    (finance ? defaultMonth(finance, currentMonth()) : null)
  const title = pageAt(pathname)?.title
  // Ajustes, then Pessoas over it: closing one shows the one below.
  const [trail, setTrail] = useState<readonly string[]>([])
  const here = title ? pathname + search : null
  if (here === null ? trail.length > 0 : trail[trail.length - 1] !== here) {
    const seenAt = trail.findIndex((path) => path.split('?')[0] === pathname)
    setTrail(
      here === null
        ? []
        : [...(seenAt < 0 ? trail : trail.slice(0, seenAt)), here],
    )
  }
  if (!inMonths && !title) return <Outlet />
  return (
    <>
      <MonthsPage at={month} notice={notice} />
      {Boolean(finance?.months.length) && (
        <button
          type="button"
          className="glass wallet-launch-pill"
          aria-label="Lançar gasto ou entrada"
          onClick={onLaunch}
        >
          <PlusIcon />
          Lançar
        </button>
      )}
      {here !== null &&
        trail.map((address, index) => {
          const before = trail[index - 1]
          const page = pageAt(address)!
          return (
            <Modal
              key={page.path}
              title={page.title}
              className="page-modal"
              onClose={() =>
                void navigate(before ?? (month ? monthPath(month) : '/meses'))
              }
            >
              {/* Its own address, also while another page is on top. */}
              <Routes location={address}>
                <Route path={page.path} element={<page.Page />} />
              </Routes>
            </Modal>
          )
        })}
    </>
  )
}

/** A computer in the glass looks: everything of the app in one bar on top. */
function DeskBar({ onLaunch }: { readonly onLaunch: () => void }) {
  return (
    <header className="desk-top">
      <div className="desk-brand">
        <Brand />
        <SaveNotice />
      </div>
      <nav className="glass" aria-label="Seções">
        <Lens />
        <NavLink to="/meses">Mês</NavLink>
        <NavLink to="/pessoas">Pessoas</NavLink>
        <NavLink to="/config">Ajustes</NavLink>
      </nav>
      <div className="glass desk-tools">
        <Lens />
        <ShadeButton className="desk-shade" />
        <ExcelButton />
        <button
          type="button"
          className="desk-launch"
          aria-label="Lançar gasto ou entrada"
          onClick={onLaunch}
        >
          <PlusIcon />
          Lançar
        </button>
      </div>
    </header>
  )
}

export function AppShell() {
  const { glass } = useLook()
  const wallet = useWallet()
  const [launching, setLaunching] = useState(false)
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const finance = useFinance()
  useCategorySetup(finance.data)
  const toast = useToast()
  useBankAutoSync(finance.data, toast)
  useShareSync(finance.data)
  useSharedLive()
  useEffect(() => watchSlidingPills(document.body), [])
  useMonthStart(finance.data, toast)
  useAutoDebit(finance.data, toast)
  const review = useReview(finance.data)
  const inMonths = useMatch('/meses/:ym')
  const openLaunch = () => {
    // Nothing to put things in yet.
    if (finance.data && !finance.data.months.length)
      return toast('Crie um mês primeiro, na aba Meses.')
    // Opens right away; the form shows up as soon as the data arrives.
    setLaunching(true)
  }
  const reviewing = review.open && finance.data && (
    <ReviewModal finance={finance.data} onClose={() => review.setOpen(false)} />
  )
  const arrived =
    review.pending === 1
      ? '1 compra nova do banco'
      : `${review.pending} compras novas do banco`
  const banners = (
    <>
      {review.pending > 0 &&
        inMonths &&
        (glass ? (
          <section
            className="glass wallet-pane look-tip one"
            aria-label="Chegou do banco"
          >
            <Lens />
            <p>
              <b>{arrived}</b>
              Falta dizer de quem é cada uma.
            </p>
            <button
              type="button"
              className="btn primary"
              onClick={() => review.setOpen(true)}
            >
              Conferir
            </button>
          </section>
        ) : (
          <button
            type="button"
            className="review-banner"
            onClick={() => review.setOpen(true)}
          >
            <b>{arrived}</b>
            <span>Conferir</span>
          </button>
        ))}
      {inMonths && <InvitationBanner />}
    </>
  )
  if (wallet)
    return (
      <ProfileProvider>
        <EditorProvider>
          <Scenery />
          <a className="skip-link" href="#conteudo">
            Ir para o conteúdo
          </a>
          <main id="conteudo" className="wallet-frame" tabIndex={-1}>
            <WalletFrame
              finance={finance.data}
              notice={{
                count: review.pending,
                open: () => review.setOpen(true),
              }}
              onLaunch={openLaunch}
            />
          </main>
          {reviewing}
          {launching && finance.data && (
            <WalletLaunch
              finance={finance.data}
              openMonth={parseMonth(inMonths?.params.ym)}
              onClose={() => setLaunching(false)}
            />
          )}
        </EditorProvider>
      </ProfileProvider>
    )
  if (glass)
    return (
      <ProfileProvider>
        <EditorProvider>
          <Scenery />
          <a className="skip-link" href="#conteudo">
            Ir para o conteúdo
          </a>
          <DeskBar onLaunch={openLaunch} />
          <main id="conteudo" className="desk-page" tabIndex={-1}>
            {banners}
            <Outlet />
          </main>
          {reviewing}
          {launching && finance.data && (
            <WalletLaunch
              finance={finance.data}
              openMonth={parseMonth(inMonths?.params.ym)}
              onClose={() => setLaunching(false)}
            />
          )}
        </EditorProvider>
      </ProfileProvider>
    )
  return (
    <ProfileProvider>
      <HeaderSlotContext.Provider value={slot}>
        <EditorProvider>
          <a className="skip-link" href="#conteudo">
            Ir para o conteúdo
          </a>
          <div className="shell">
            <Header onSlot={setSlot} />
            {/* Phones: the list fades out before the floating bar. */}
            <div className="tabs-fade" aria-hidden="true" />
            <nav className="app-tabs" aria-label="Seções">
              {/* On a computer the bar is a side column headed by the wordmark. */}
              <Brand heading={false} />
              <NavLink className="tab" to="/meses">
                <CalendarIcon />
                Meses
              </NavLink>
              <NavLink className="tab" to="/cartoes">
                <CardIcon />
                Cartões
              </NavLink>
              <button
                type="button"
                className="tab-add"
                aria-label="Lançar gasto ou entrada"
                onClick={openLaunch}
              >
                <PlusIcon />
                <span>Lançar</span>
              </button>
              <NavLink className="tab" to="/assinaturas">
                <RepeatIcon />
                Assinaturas
              </NavLink>
              <NavLink className="tab tab-config" to="/config">
                <GearIcon />
                Ajustes
              </NavLink>
            </nav>
            <main id="conteudo" className="app-content" tabIndex={-1}>
              {banners}
              <Outlet />
            </main>
          </div>
          {reviewing}
          {launching && finance.data && (
            <LaunchModal
              finance={finance.data}
              openMonth={parseMonth(inMonths?.params.ym)}
              onClose={() => setLaunching(false)}
            />
          )}
        </EditorProvider>
      </HeaderSlotContext.Provider>
    </ProfileProvider>
  )
}
