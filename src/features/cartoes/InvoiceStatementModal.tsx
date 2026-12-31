import { useLook } from '../../app/look'
import type { Card, Finance, InvoiceRow } from '../../data/finance'
import { today } from '../../data/useFinance'
import { cents, formatMoney } from '../../domain/money'
import { dateBR, monthName } from '../../domain/months'
import { timeLabel, whenLabel } from '../../domain/timeline'
import { Modal } from '../../ui/Modal'
import {
  invoiceStatement,
  statementCsv,
  type StatementRow,
} from './invoiceStatement'

function Rows({
  title,
  rows,
}: {
  readonly title: string
  readonly rows: readonly StatementRow[]
}) {
  const { glass } = useLook()
  if (!rows.length) return null
  // The day is already in front of a purchase; an installment has only this.
  const time = (row: StatementRow) =>
    glass && row.at
      ? row.date
        ? timeLabel(row.at)
        : whenLabel(null, row.at, today())
      : null
  return (
    <section aria-label={title}>
      <h3 className="statement-label">
        {title} · {rows.length}
      </h3>
      <ul className="statement-list">
        {rows.map((row) => (
          <li key={row.key}>
            <span className="statement-date">
              {row.date ? dateBR(row.date).slice(0, 5) : ''}
            </span>
            <span className="statement-text">
              <b>{row.description}</b>
              <small>
                {[time(row), row.detail, row.who].filter(Boolean).join(' · ')}
              </small>
            </span>
            <b className="statement-amount">{formatMoney(row.amount)}</b>
          </li>
        ))}
      </ul>
    </section>
  )
}

/**
 * Everything on one invoice, whoever it is from, with what was launched next
 * to the bank's total: to check it against the bank's statement.
 */
export function InvoiceStatementModal({
  card,
  invoice,
  finance,
  onClose,
}: {
  readonly card: Card
  readonly invoice: InvoiceRow
  readonly finance: Finance
  readonly onClose: () => void
}) {
  const statement = invoiceStatement(finance, invoice)
  const month = monthName(invoice.month).toLowerCase()
  const download = () => {
    const blob = new Blob([statementCsv(statement)], {
      type: 'text/csv;charset=utf-8',
    })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = `Fatura ${card.name} ${invoice.month}.csv`
    link.click()
    URL.revokeObjectURL(link.href)
  }
  const gap = statement.gap
  return (
    <Modal
      title={`Fatura ${card.name} · ${month}`}
      onClose={onClose}
      actions={
        <>
          <button type="button" className="btn ghost" onClick={download}>
            Baixar planilha
          </button>
          <button type="button" className="btn primary" onClick={onClose}>
            Fechar
          </button>
        </>
      }
    >
      <dl className="statement-totals">
        {statement.bank !== null && (
          <div>
            <dt>Total no banco</dt>
            <dd>{formatMoney(statement.bank)}</dd>
          </div>
        )}
        <div>
          <dt>Lançado</dt>
          <dd>{formatMoney(statement.launched)}</dd>
        </div>
      </dl>
      {gap !== null && (
        <p className="bank-gap" role="status">
          {gap > 0
            ? `O lançado passa do banco em ${formatMoney(gap)}: alguma compra está em dobro ou é de outro mês.`
            : `Faltam ${formatMoney(cents(-gap))} pra bater com o banco.`}
        </p>
      )}
      <Rows title="Compras" rows={statement.purchases} />
      <Rows title="Todo mês" rows={statement.monthly} />
    </Modal>
  )
}
