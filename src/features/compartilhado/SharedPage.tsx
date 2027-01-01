import { today } from '../../data/useFinance'
import { monthToPay } from '../../domain/owed'
import { PageColumns } from '../../ui/PageColumns'
import { HeaderSlot } from '../../app/headerSlot'
import { useWide } from '../../app/headerSlotContext'
import { useLook } from '../../app/look'
import { Lens } from '../../glass/Lens'
import { InvoiceDates } from './InvoiceDates'
import { SharedGlass } from './SharedGlass'
import { useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { currentMonth, parseMonth } from '../../app/paths'
import { answerInvitation, invitationsKey } from '../../data/people'
import type { SharedView } from '../../data/shared'
import { useUserId } from '../../data/useFinance'
import { sharedKey, useSharedWithMe } from '../../data/useShared'
import { BANKS, bankName } from '../../domain/banks'
import { formatMoney, type Cents } from '../../domain/money'
import { monthName, type Month } from '../../domain/months'
import { pixKeyKind, pixKeyText, pixKeyValue } from '../../domain/pix'
import { BankLogo } from '../../ui/BankLogo'
import { ChangingText } from '../../ui/ChangingText'
import { ArmedButton } from '../../ui/controls'
import { EmptyState } from '../../ui/EmptyState'
import { LoadError, Loading } from '../../ui/LoadStates'
import { useToast } from '../../ui/toastContext'
import { MonthBar } from '../meses/MonthBar'
import { OtherByType } from '../meses/OtherByType'
import { SpendingList } from '../meses/SpendingBlock'
import { TimelineView } from '../meses/TimelineView'
import {
  sharedDates,
  sharedDefaultMonth,
  sharedOwed,
  sharedFinance,
  sharedMonth,
} from './sharedFinance'

type View = 'tipo' | 'data' | 'categoria'
const VIEWS: [View, string][] = [
  ['tipo', 'Por tipo'],
  ['data', 'Por data'],
  ['categoria', 'Por categoria'],
]
// Read only: tapping a purchase opens nothing.
const nothing = () => {}

/** "Pague tudo por Pix": the owner's key, its bank, and a copy button. */
function PixBlock({
  view,
  due,
}: {
  readonly view: SharedView
  readonly due: Cents
}) {
  const toast = useToast()
  const key = view.pixKey!
  const bank = BANKS.find((item) => item.key === view.pixBank)?.key ?? null
  const copy = () => {
    const value = pixKeyValue(key)
    void (navigator.clipboard?.writeText(value) ?? Promise.reject())
      .then(() => toast('Chave Pix copiada'))
      .catch(() => toast(`Chave Pix: ${value}`))
  }
  return (
    <section className="block pix-block" aria-labelledby="pix">
      <div className="block-head">
        <h2 id="pix">Pagar por Pix</h2>
      </div>
      <div className="pix-body">
        {bank && <BankLogo bank={bank} className="pix-logo" />}
        <p>
          {due > 0
            ? `Transfira ${formatMoney(due)} pro ${view.ownerName}`
            : `Pra pagar o ${view.ownerName}`}
          {bank && ` no ${bankName(bank)}`}.
          <span className="pix-key">
            {pixKeyKind(key)} {pixKeyText(key)}
          </span>
        </p>
        <button type="button" className="btn primary" onClick={copy}>
          Copiar chave
        </button>
      </div>
    </section>
  )
}

/** One owner's cards, as the other person sees them. */
function SharedMonths({
  view,
  base,
  leave,
}: {
  readonly view: SharedView
  readonly base: string
  /** Glass looks: the way out of the list closes the page. */
  readonly leave?: ReactNode
}) {
  const { glass } = useLook()
  const [params] = useSearchParams()
  const [tab, setTab] = useState<View>('tipo')
  const finance = sharedFinance(view, currentMonth())
  const refs = finance.months.map((item) => item.ref)
  const picked = parseMonth(params.get('mes') ?? undefined)
  const selected: Month | null =
    picked && refs.includes(picked)
      ? picked
      : glass && refs.length
        ? monthToPay(sharedOwed(view, finance), today())
        : sharedDefaultMonth(view, finance, currentMonth())
  if (!selected)
    return (
      <EmptyState title="Nada por aqui ainda">
        Quando {view.ownerName} marcar uma compra como sua, ela aparece aqui.
      </EmptyState>
    )
  const month = sharedMonth(view, finance, selected)
  const dates = sharedDates(view, finance, selected)
  const pathFor = (ref: Month) =>
    `${base}${base.includes('?') ? '&' : '?'}mes=${ref}`
  if (glass)
    return (
      <SharedGlass
        view={view}
        finance={finance}
        month={selected}
        pathFor={pathFor}
      >
        {leave}
      </SharedGlass>
    )
  return (
    <>
      <HeaderSlot>
        <MonthBar
          selected={selected}
          months={refs}
          pathFor={pathFor}
          onOpenList={nothing}
          onCreateNext={nothing}
          canCreate={false}
        />
      </HeaderSlot>
      <PageColumns
        side={
          <>
            <section
              className="hero"
              aria-label={`O que você deve ao ${view.ownerName}`}
            >
              <div className="hero-label">
                {month.due > 0
                  ? `Falta pagar ao ${view.ownerName} em ${monthName(selected)}`
                  : `${monthName(selected)} com ${view.ownerName}`}
              </div>
              <p className="hero-num">
                <ChangingText>{formatMoney(month.due)}</ChangingText>
              </p>
              {month.owed > 0 && month.due === 0 ? (
                <p className="paid-status">
                  Você pagou tudo de {monthName(selected).toLowerCase()} (
                  {formatMoney(month.owed)}).
                </p>
              ) : (
                <p className="bar-cap">
                  Nos cartões do {view.ownerName}: {formatMoney(month.owed)}
                  {month.paid > 0 &&
                    ` · você já pagou ${formatMoney(month.paid)}`}
                </p>
              )}
            </section>

            {view.pixKey && <PixBlock view={view} due={month.due} />}
          </>
        }
      >
        <section className="block" aria-labelledby="suas-compras">
          <div className="block-head">
            <h2 id="suas-compras">Suas compras</h2>
          </div>
          <div
            className="segmented views"
            role="group"
            aria-label="Ver suas compras"
          >
            {VIEWS.map(([key, label]) => (
              <button
                type="button"
                key={key}
                aria-pressed={tab === key}
                onClick={() => setTab(key)}
              >
                {label}
              </button>
            ))}
          </div>
          {tab === 'tipo' && (
            <OtherByType
              finance={finance}
              month={selected}
              onOpen={nothing}
              empty="Nenhuma compra sua neste mês."
              dates={(cardId) => (
                <InvoiceDates
                  dates={dates.find((item) => item.card.id === cardId)}
                />
              )}
            />
          )}
          {tab === 'data' && (
            <TimelineView finance={finance} month={selected} onOpen={nothing} />
          )}
          {tab === 'categoria' && (
            <SpendingList finance={finance} month={selected} onOpen={nothing} />
          )}
        </section>
      </PageColumns>
    </>
  )
}

/** Someone who accepted an invitation can leave it. */
function LeaveList({
  view,
  personId,
}: {
  readonly view: SharedView
  readonly personId: string
}) {
  const { glass } = useLook()
  const userId = useUserId()
  const client = useQueryClient()
  const toast = useToast()
  const navigate = useNavigate()
  return (
    <p className="shared-leave">
      <ArmedButton
        className={glass ? 'row-button danger' : 'link-button'}
        onConfirm={() =>
          void answerInvitation(personId, false)
            .then(() => {
              void client.invalidateQueries({
                queryKey: invitationsKey(userId),
              })
              void client.invalidateQueries({ queryKey: sharedKey(userId) })
              toast(`Você saiu da lista de ${view.ownerName}`)
              void navigate('/pessoas')
            })
            .catch(() =>
              toast('Não consegui salvar. Confere a internet e tenta de novo.'),
            )
        }
      >
        {`Sair da lista de ${view.ownerName}`}
      </ArmedButton>
    </p>
  )
}

/**
 * "Cartões do Caio": what someone who shares their cards marked as yours,
 * read only, kept fresh.
 */
export function SharedPage() {
  const [params] = useSearchParams()
  const { glass } = useLook()
  const wide = useWide()
  const query = useSharedWithMe()
  if (query.isPending) return <Loading />
  if (!query.data) return <LoadError onRetry={() => query.refetch()} />
  const owner = params.get('de')
  const view =
    query.data.find((item) => item.ownerId === owner) ?? query.data[0]
  if (!view)
    return (
      <EmptyState title="Nada compartilhado com você">
        Quando alguém compartilhar os cartões com a sua conta, aparece aqui.
      </EmptyState>
    )
  const base = owner ? `/compartilhado?de=${owner}` : '/compartilhado'
  const leave = view.personId && (
    <LeaveList view={view} personId={view.personId} />
  )
  if (glass) {
    const months = <SharedMonths view={view} base={base} leave={leave} />
    return wide ? (
      <section className="glass desk-pane shared-pane">
        <Lens />
        <h2>Cartões do {view.ownerName}</h2>
        {months}
      </section>
    ) : (
      months
    )
  }
  return (
    <>
      <h2 className="page-title">Cartões do {view.ownerName}</h2>
      <SharedMonths view={view} base={base} />
      {leave}
    </>
  )
}
