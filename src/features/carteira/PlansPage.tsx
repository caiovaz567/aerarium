import { today } from '../../data/useFinance'
import { whenLabel } from '../../domain/timeline'
import { useState, type ReactNode } from 'react'
import type { Card, Finance, PlanRow } from '../../data/finance'
import { cents, formatMoney, sumMoney } from '../../domain/money'
import { addMonths, monthShort, type Month } from '../../domain/months'
import { isOwners, OTHER } from '../../domain/people'
import { AddButton } from '../../ui/controls'
import { cardsView, shortDate, type PlanLine } from '../cartao/cardView'
import { BigMoney } from './BigMoney'
import { ownPlans } from './walletView'
import { CardArt } from '../../ui/CardArt'
import { OnCard } from '../meses/Payment'
import { Line, Section } from './parts'

/** "5 de 10", in the square that leads the line. */
export function InstallmentMark({
  line,
}: {
  readonly line: { readonly number: number; readonly totalInstallments: number }
}) {
  return (
    <>
      <b>{line.number}</b>
      <small>de {line.totalInstallments}</small>
    </>
  )
}

/**
 * Every installment plan in one place (a phone's wallet): what each charges in
 * the month, card by card, when it ends, and the ones already paid off.
 */
export function PlansPage({
  finance,
  month,
  loose,
  onOpen,
  onDelete,
  onNew,
}: {
  readonly finance: Finance
  readonly month: Month
  /** The lines of those paid apart from any card, with their check. */
  readonly loose: readonly ReactNode[]
  readonly onOpen: (plan: PlanRow) => void
  /** Nothing is deleted from a forecast. */
  readonly onDelete?: ((plan: PlanRow) => void) | undefined
  readonly onNew: () => void
}) {
  const [settled, setSettled] = useState(false)
  const view = cardsView(finance, month)
  const { lines: mine, total, left } = ownPlans(finance, month)
  const row = (line: PlanLine, on?: Card | 'loose') => (
    <Line
      key={line.plan.id}
      mark={<InstallmentMark line={line} />}
      name={line.plan.description}
      detail={[
        whenLabel(null, line.plan.occurredAt, today()),
        line.number === line.totalInstallments
          ? 'última'
          : `até ${monthShort(addMonths(month, line.totalInstallments - line.number))}`,
        on === 'loose' && 'fora dos cartões',
      ]
        .filter(Boolean)
        .join(' · ')}
      value={formatMoney(line.amount)}
      under={on && on !== 'loose' && <OnCard card={on} />}
      onOpen={() => onOpen(line.plan)}
      onDelete={onDelete && (() => onDelete(line.plan))}
    />
  )
  /** Someone else's plans, on any card or on none. */
  const theirs = (isTheirs: (plan: PlanRow) => boolean) => [
    ...view.blocks.flatMap((block) =>
      block.plans
        .filter((line) => isTheirs(line.plan))
        .map((line) => row(line, block.card)),
    ),
    ...view.loose
      .filter((line) => isTheirs(line.plan))
      .map((line) => row(line, 'loose')),
  ]
  const people = [
    ...(finance.otherPerson
      ? [
          {
            key: OTHER,
            name: finance.otherPerson,
            lines: theirs((plan) => Boolean(plan.forOther) && !plan.personId),
          },
        ]
      : []),
    ...(finance.people ?? []).map((person) => ({
      key: person.id,
      name: person.name,
      lines: theirs((plan) => plan.personId === person.id),
    })),
  ]
  return (
    <>
      <div className="page-hero">
        <BigMoney value={total} />
        <p>
          {mine.length
            ? `Ainda faltam ${formatMoney(cents(left))} no total`
            : 'Nenhuma parcela sua nesse mês'}
        </p>
      </div>
      {view.blocks.map(({ card, plans }) => {
        const lines = plans.filter((line) => isOwners(line.plan))
        return (
          <Section
            key={card.id}
            title={card.name}
            mark={<CardArt card={card} size="xs" />}
            end={
              lines.length > 1
                ? formatMoney(sumMoney(lines.map((line) => line.amount)))
                : undefined
            }
          >
            {lines.map((line) => row(line))}
          </Section>
        )
      })}
      <Section title="Fora dos cartões">{loose}</Section>
      {people.map((person) => (
        <Section key={person.key} title={`De ${person.name}`}>
          {person.lines}
        </Section>
      ))}
      {settled && (
        <Section title="Já quitadas">
          {view.archived.map(({ plan, settledOn, paidCount, card }) => (
            <Line
              key={plan.id}
              name={plan.description}
              detail={[
                settledOn ? `quitada em ${shortDate(settledOn)}` : 'quitada',
                `${paidCount} de ${paidCount}`,
              ]
                .filter(Boolean)
                .join(' · ')}
              value={formatMoney(plan.installmentAmount)}
              under={card && <OnCard card={card} />}
              onOpen={() => onOpen(plan)}
            />
          ))}
        </Section>
      )}
      {!settled && view.archived.length > 0 && (
        <button
          type="button"
          className="see-all"
          onClick={() => setSettled(true)}
        >
          Ver {view.archived.length} já{' '}
          {view.archived.length === 1 ? 'quitada' : 'quitadas'}
        </button>
      )}
      <AddButton onClick={onNew}>Adicionar parcelamento</AddButton>
    </>
  )
}
