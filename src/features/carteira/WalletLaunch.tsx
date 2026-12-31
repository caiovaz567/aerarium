import { useMemo, useState } from 'react'
import type { Finance } from '../../data/finance'
import { categoryHistory } from '../../data/categoryOps'
import { editOps } from '../../data/editOps'
import { today as todayDate, useFinanceOp } from '../../data/useFinance'
import { monthBalance } from '../../domain/balance'
import { isBankKey, paidFromName } from '../../domain/banks'
import { subscriptionFirstMonth } from '../../domain/cardDates'
import { suggestCategory } from '../../domain/categories'
import { splitInstallments } from '../../domain/installments'
import { formatMoney, maskMoneyInput, sumMoney } from '../../domain/money'
import {
  addMonths,
  monthLabel,
  monthName,
  monthOf,
  type Month,
} from '../../domain/months'
import { ME, OTHER, whoFields, type Who } from '../../domain/people'
import { instantToSaoPaulo, saoPauloToInstant } from '../../domain/timeline'
import { FileIcon, LayersIcon } from '../../ui/icons'
import { Modal } from '../../ui/Modal'
import { useWide } from '../../app/headerSlotContext'
import { useToast } from '../../ui/toastContext'
import {
  buildLaunch,
  launchCards,
  launchMonths,
  NO_CARD,
  suggestMonth,
  type Launch,
  type LaunchKind,
} from '../lancar/launch'
import { forecastFinance } from '../meses/forecast'
import { readMoney } from '../meses/forms'
import { recentPurchases } from './recentPurchases'
import {
  PickCard,
  PickCategory,
  PickDate,
  PickDay,
  PickList,
  PickPaidFrom,
  PickRow,
  PickSwitch,
  PickWho,
} from '../../ui/PickRow'

type How = 'vista' | 'parcelado' | 'mes'
const HOWS: readonly [How, string][] = [
  ['vista', 'À vista'],
  ['parcelado', 'Parcelado'],
  ['mes', 'Todo mês'],
]
const COUNTS = Array.from({ length: 47 }, (_, index) => index + 2)
const FROM_KEY = 'aerarium.lancar.saiuDe'
const WHERE_KEY = 'aerarium.lancar.onde'

const remembered = (key: string) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null /* private mode */
  }
}
const remember = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* private mode: not remembered */
  }
}

/**
 * Lançar in the glass looks: one screen, no steps. The value and "Lançar" are
 * enough; everything else is already filled in and changes in place. It writes
 * exactly what the other Lançar does (buildLaunch).
 */
export function WalletLaunch({
  finance,
  openMonth,
  onClose,
}: {
  readonly finance: Finance
  readonly openMonth: Month | null
  readonly onClose: () => void
}) {
  // A computer has room for the details.
  const wide = useWide()
  const run = useFinanceOp()
  const toast = useToast()
  const day = todayDate()
  const cards = launchCards(finance)
  const [income, setIncome] = useState(false)
  const [value, setValue] = useState('')
  const [description, setDescription] = useState('')
  const [where, setWhere] = useState(() => {
    const last = remembered(WHERE_KEY)
    return last === NO_CARD || cards.some((card) => card.id === last)
      ? last!
      : (cards[0]?.id ?? NO_CARD)
  })
  const [how, setHow] = useState<How>('vista')
  const [count, setCount] = useState(2)
  const [chargeDay, setChargeDay] = useState(() => Number(day.slice(8)))
  const [paid, setPaid] = useState(true)
  const [who, setWho] = useState<Who>(ME)
  const [paidFrom, setPaidFrom] = useState(() => {
    const last = remembered(FROM_KEY)
    return paidFromName(last) ? last : null
  })
  const [pickedMonth, setPickedMonth] = useState<Month | null>(null)
  const [pickedCategory, setPickedCategory] = useState<{
    readonly id: string | null
  } | null>(null)
  const [when, setWhen] = useState(() => instantToSaoPaulo(new Date()))
  const [error, setError] = useState('')

  const card = income ? null : (cards.find((item) => item.id === where) ?? null)
  // What it is follows from the choices: nobody has to name it first.
  const kind: LaunchKind | 'assinatura' = income
    ? 'entrada'
    : how === 'parcelado'
      ? 'parcelado'
      : how === 'mes'
        ? card
          ? 'assinatura'
          : 'debito'
        : 'gasto'
  const target =
    pickedMonth ?? suggestMonth(finance, { openMonth, card, today: day })
  const months = launchMonths(finance, monthOf(day), target)
  const existing = new Set(finance.months.map((item) => item.ref))
  const categoryId = pickedCategory
    ? pickedCategory.id
    : suggestCategory(description, finance.categories, categoryHistory(finance))
  const category = finance.categories.find((item) => item.id === categoryId)
  const canMarkOther =
    Boolean(
      finance.otherPerson || finance.people?.some((item) => !item.gone),
    ) &&
    (kind === 'parcelado' || kind === 'gasto')
  const owner = canMarkOther ? who : ME
  const ownerName =
    owner === OTHER
      ? finance.otherPerson
      : finance.people?.find((item) => item.id === owner)?.name
  const recent = useMemo(
    () => (income ? [] : recentPurchases(finance, cards)),
    [finance, cards, income],
  )

  const amount = (() => {
    const read = value ? readMoney(value) : null
    return read && 'amount' in read && read.amount > 0 ? read.amount : null
  })()
  // While the value is being typed it goes through a few cents, which cannot be
  // split: nothing is said about the installments until it can.
  const splitIn = (times: number) =>
    amount && amount >= times ? splitInstallments(amount, times) : null
  const split = kind === 'parcelado' ? splitIn(count) : null

  /** What would be written, or why it cannot be. */
  const build = (): Launch | string => {
    if (!amount) return 'Coloca o valor.'
    if (!target) return 'Crie um mês primeiro.'
    if (kind === 'assinatura') {
      const row = {
        id: crypto.randomUUID(),
        cardId: card!.id,
        name: description.trim() || category?.name || 'Assinatura',
        amount,
        chargeDay,
        note: null,
        active: true,
        categoryId,
        startedOn: day,
        firstMonth: subscriptionFirstMonth(
          day,
          card,
          finance.dueNextMonth ?? false,
        ),
      }
      return {
        op: editOps.addSubscription(row),
        undo: editOps.removeSubscription(row),
        message: `${row.name}: ${formatMoney(amount)} todo mês no ${card!.name}`,
      }
    }
    if (kind === 'debito' && !isBankKey(paidFrom))
      return 'Escolhe de qual banco sai o débito.'
    try {
      return buildLaunch(finance, {
        kind,
        amount,
        installments: count,
        description,
        where: card?.id ?? NO_CARD,
        // Made for someone, it is already gone: that is what they owe.
        paid: paid || owner !== ME,
        month: target,
        today: day,
        categoryId: income ? null : categoryId,
        occurredAt:
          kind === 'gasto' || kind === 'parcelado'
            ? saoPauloToInstant(when)
            : null,
        ...whoFields(owner),
        paidFrom:
          kind === 'debito' || (kind === 'gasto' && !card) ? paidFrom : null,
        autoDebitDay: kind === 'debito' ? chargeDay : null,
      })
    } catch (reason) {
      return (reason as Error).message
    }
  }

  // Said before launching: how the month ends up, with the app's own sums.
  const effect = (() => {
    const launch = amount && target ? build() : null
    if (!launch || typeof launch === 'string' || !target) return null
    const each = split?.installmentAmount ?? amount!
    const after = launch.op.apply(finance)
    // A month not created yet is seen as the forecast shows it.
    const seen = after.months.some((item) => item.ref === target)
      ? after
      : forecastFinance(after, target)
    if (ownerName)
      return (
        <>
          {ownerName} fica te devendo mais <b>{formatMoney(each)}</b>
          {kind === 'gasto' && !card && (
            <>
              , e {monthName(target).toLowerCase()} fica com{' '}
              <b>{formatMoney(monthBalance(target, seen).available)}</b> até
              voltar
            </>
          )}
        </>
      )
    return (
      <>
        {monthName(target)} fica com{' '}
        <b>{formatMoney(monthBalance(target, seen).available)}</b>
      </>
    )
  })()

  const save = () => {
    const launch = build()
    if (typeof launch === 'string') return setError(launch)
    if (!income) remember(WHERE_KEY, card?.id ?? NO_CARD)
    if (kind === 'debito' || (kind === 'gasto' && !card))
      remember(FROM_KEY, paidFrom ?? '')
    run(launch.op)
    onClose()
    toast(launch.message, {
      label: 'Desfazer',
      onClick: () => run(launch.undo),
    })
  }

  const end =
    target && kind === 'parcelado' ? addMonths(target, count - 1) : null
  const question = income
    ? 'Quanto entrou?'
    : how === 'parcelado'
      ? 'Valor total da compra'
      : how === 'mes'
        ? 'Valor de cada mês'
        : 'Quanto foi?'
  const range = target && end && (
    <>
      {`De ${monthName(target).toLowerCase()} até ${monthName(end).toLowerCase()}${end.slice(0, 4) === target.slice(0, 4) ? '' : ` de ${end.slice(0, 4)}`}`}
      {split && split.finalAdjustment !== 0 && (
        <>
          , a última de{' '}
          {formatMoney(
            sumMoney([split.installmentAmount, split.finalAdjustment]),
          )}
        </>
      )}
    </>
  )
  const toWhere = (id: string) => {
    setWhere(id)
    setPickedMonth(null)
  }
  // Every choice is one line, already filled in: nothing to open to find out
  // what there is.
  const rows = (
    <PickList>
      {!income && (
        <PickCard
          label="Onde"
          cards={cards}
          value={where}
          onChange={toWhere}
          none="Pix ou dinheiro"
          noneValue={NO_CARD}
        />
      )}
      {!income && how === 'parcelado' && (
        <PickRow
          mark={<LayersIcon />}
          label="Vezes"
          value={String(count)}
          options={COUNTS.map((item) => {
            const each = splitIn(item)
            return [
              String(item),
              each
                ? `${item} de ${formatMoney(each.installmentAmount)}`
                : `${item} vezes`,
            ]
          })}
          onChange={(next) => setCount(Number(next))}
        />
      )}
      {!income && how === 'mes' && (
        <PickDay
          label="Dia"
          value={String(chargeDay)}
          onChange={(next) => setChargeDay(Number(next))}
        />
      )}
      {(kind === 'debito' || (kind === 'gasto' && !card)) && (
        <PickPaidFrom
          cards={finance.cards}
          value={paidFrom}
          onChange={setPaidFrom}
          bankOnly={kind === 'debito'}
        />
      )}
      {!income && (
        <PickCategory
          categories={finance.categories}
          value={categoryId}
          onChange={(id) => setPickedCategory({ id })}
        />
      )}
      {canMarkOther && (
        <PickWho
          other={finance.otherPerson}
          people={finance.people}
          value={who}
          onChange={setWho}
        />
      )}
      {(kind === 'gasto' || kind === 'parcelado') && (
        <PickDate
          label="Quando"
          time
          required
          value={when}
          onChange={setWhen}
        />
      )}
      {kind !== 'assinatura' && target && (
        <PickRow
          mark={<FileIcon />}
          label={kind === 'parcelado' ? 'Começa em' : 'Entra em'}
          value={target}
          options={months.map((ref) => [
            ref,
            `${monthLabel(ref)}${kind === 'parcelado' || existing.has(ref) ? '' : ' (novo)'}`,
          ])}
          onChange={(next) => setPickedMonth(next as Month)}
        />
      )}
      {kind === 'gasto' && !card && owner === ME && (
        <PickSwitch label="Já paguei" checked={paid} onChange={setPaid} />
      )}
    </PickList>
  )

  const linkedHint = cards.length < finance.cards.length && (
    <p className="launch-hint">
      Os cartões ligados ao banco não aparecem: as compras deles chegam
      sozinhas.
    </p>
  )
  return (
    <Modal
      title="Lançar"
      onClose={onClose}
      initialFocus="#lancar-valor"
      className={wide ? 'launch-modal roomy' : 'launch-modal'}
      header={
        <div className="segmented launch-dir" role="group" aria-label="Tipo">
          {(
            [
              [false, 'Gasto'],
              [true, 'Entrada'],
            ] as const
          ).map(([key, label]) => (
            <button
              type="button"
              key={label}
              aria-pressed={income === key}
              onClick={() => {
                setIncome(key)
                setPickedMonth(null)
                setError('')
              }}
            >
              {label}
            </button>
          ))}
        </div>
      }
    >
      <form
        className="wallet-launch"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          save()
        }}
      >
        {/* On a phone this scrolls, and "Lançar" stays in sight below it. */}
        <div className="launch-scroll">
          <div className="launch-main">
            <div className="launch-amount">
              <label htmlFor="lancar-valor">{question}</label>
              <div className="big-money">
                <span className={value ? '' : 'empty'}>
                  <small>R$</small>
                  <b aria-hidden="true">{(value || '0,00').split(',')[0]}</b>
                  <small aria-hidden="true">
                    ,{(value || '0,00').split(',')[1] ?? '00'}
                  </small>
                </span>
                {/* Only numbers: they come in from the cents (maskMoneyInput). */}
                <input
                  id="lancar-valor"
                  inputMode="numeric"
                  autoComplete="off"
                  value={value}
                  onChange={(event) => {
                    setError('')
                    setValue(maskMoneyInput(event.target.value))
                  }}
                />
              </div>
              <p className="launch-effect" aria-live="polite">
                {effect}
              </p>
            </div>

            <div className="launch-name">
              <input
                aria-label="Descrição"
                autoComplete="off"
                enterKeyHint="done"
                placeholder={income ? 'De onde veio?' : 'O que foi?'}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter') return
                  event.preventDefault()
                  event.currentTarget.blur()
                }}
              />
              {recent.length > 0 && (
                <div className="launch-recent">
                  <div aria-label="Usados há pouco">
                    {recent.map((item) => (
                      <button
                        type="button"
                        key={item.description}
                        // The field must not close before the tap lands.
                        onPointerDown={(event) => event.preventDefault()}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={(event) => {
                          setDescription(item.description)
                          setPickedCategory({ id: item.categoryId })
                          if (item.cardId) {
                            setWhere(item.cardId)
                            setPickedMonth(null)
                          }
                          event.currentTarget
                            .closest('.launch-name')
                            ?.querySelector('input')
                            ?.blur()
                        }}
                      >
                        {item.description}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {!income && (
              <>
                <div className="segmented" role="group" aria-label="Como pagou">
                  {HOWS.map(([key, label]) => (
                    <button
                      type="button"
                      key={key}
                      aria-pressed={how === key}
                      onClick={() => {
                        setHow(key)
                        setError('')
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          <div className="launch-picks">
            {rows}
            {range && <p className="launch-hint">{range}</p>}
            {!income && linkedHint}
          </div>
        </div>
        <p className="form-error" role="alert">
          {error}
        </p>
        <button type="submit" className="wide-action" disabled={!amount}>
          Lançar
        </button>
      </form>
    </Modal>
  )
}
