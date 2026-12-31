import {
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
  useSearchParams,
} from 'react-router'
import { CardRedirect, CardsPage } from '../features/cartoes/CardsPage'
import { SharedPage } from '../features/compartilhado/SharedPage'
import { SettingsPage } from '../features/config/SettingsPage'
import { PeoplePage } from '../features/pessoas/PeoplePage'
import { LoginPage } from '../features/login/LoginPage'
import { ResetPasswordPage } from '../features/login/ResetPasswordPage'
import { MonthsIndex, MonthsPage } from '../features/meses/MonthsPage'
import { SubscriptionsPage } from '../features/assinaturas/SubscriptionsPage'
import { PrivacyPage } from '../features/privacidade/PrivacyPage'
import { AppShell } from './AppShell'
import { useAuth } from './authContext'
import { useLook } from './look'
import { monthPath, parseMonth } from './paths'

function RequireAuth() {
  const auth = useAuth()
  const location = useLocation()
  if (auth.status === 'loading')
    return (
      <div
        className="splash"
        role="status"
        aria-busy="true"
        aria-label="Carregando"
      />
    )
  if (auth.status === 'signed-out')
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: location.pathname + location.search }}
      />
    )
  return <Outlet />
}

/**
 * Cartões and Assinaturas are pages of "Atual" only. In the glass looks the
 * month has both: their addresses open the invoice or the list over it.
 */
function CardsRoute() {
  const { glass } = useLook()
  const [params] = useSearchParams()
  if (!glass) return <CardsPage />
  const month = parseMonth(params.get('mes'))
  const id = params.get('cartao')
  return (
    <Navigate
      to={month ? monthPath(month) : '/meses'}
      state={id ? { open: { at: 'cartao', id } } : null}
      replace
    />
  )
}

function SubscriptionsRoute() {
  const { glass } = useLook()
  return glass ? (
    <Navigate to="/meses" state={{ open: { at: 'assinaturas' } }} replace />
  ) : (
    <SubscriptionsPage />
  )
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/redefinir-senha" element={<ResetPasswordPage />} />
      <Route path="/privacidade" element={<PrivacyPage />} />
      <Route element={<RequireAuth />}>
        <Route element={<AppShell />}>
          <Route index element={<MonthsIndex />} />
          <Route path="meses" element={<MonthsIndex />} />
          <Route path="meses/:ym" element={<MonthsPage />} />
          <Route path="cartoes" element={<CardsRoute />} />
          <Route path="cartoes/:id" element={<CardRedirect />} />
          <Route path="assinaturas" element={<SubscriptionsRoute />} />
          <Route path="config" element={<SettingsPage />} />
          <Route path="pessoas" element={<PeoplePage />} />
          <Route path="compartilhado" element={<SharedPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Route>
    </Routes>
  )
}
