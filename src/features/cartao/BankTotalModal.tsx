import { useState } from 'react'
import type { Finance, InvoiceRow } from '../../data/finance'
import { ops } from '../../data/financeOps'
import { useFinanceOp } from '../../data/useFinance'
import { bankTotalOf } from '../../domain/invoices'
import { formatMoneyInput } from '../../domain/money'
import { MoneyField } from '../../ui/controls'
import { Modal } from '../../ui/Modal'
import { useToast } from '../../ui/toastContext'
import { readMoney } from '../meses/forms'

/**
 * The whole invoice at the bank, typed from the card page. The other person's
 * part is it minus the owner's part. Over a total the bank sent, it is an
 * adjustment: the bank's is kept, and an empty field brings it back.
 */
export function BankTotalModal({
  finance,
  invoice,
  other,
  onClose,
}: {
  readonly finance: Finance
  readonly invoice: InvoiceRow
  readonly other: string
  readonly onClose: () => void
}) {
  const run = useFinanceOp()
  const toast = useToast()
  const current = bankTotalOf(invoice)
  const [value, setValue] = useState(
    current === null ? '' : formatMoneyInput(current),
  )
  const adjusts =
    invoice.bankTotalManual != null ||
    finance.bankRecords.some(
      (item) =>
        item.refId === invoice.id && item.externalId.startsWith('bill:'),
    )
  const [error, setError] = useState('')
  const save = () => {
    if (!value.trim()) {
      run(
        adjusts
          ? ops.adjustBankTotal(invoice, null)
          : ops.setBankTotal(invoice, null),
      )
      onClose()
      return
    }
    const read = readMoney(value)
    if ('error' in read) return setError(read.error)
    if (read.amount === current) return onClose()
    run(
      adjusts
        ? ops.adjustBankTotal(
            invoice,
            read.amount === invoice.bankTotal ? null : read.amount,
          )
        : ops.setBankTotal(invoice, read.amount),
    )
    onClose()
    toast('Salvo')
  }
  return (
    <Modal
      title="Total da fatura no banco"
      onClose={onClose}
      actions={
        <>
          <span className="spacer" />
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="btn primary" onClick={save}>
            Salvar
          </button>
        </>
      }
    >
      <div className="modal-form">
        <MoneyField
          label="Total da fatura no banco"
          value={value}
          onChange={setValue}
          hint={`O total com o que é seu e o que é do ${other}, como aparece no app do banco.`}
          autoFocus
        />
        <p className="form-error" role="alert">
          {error}
        </p>
      </div>
    </Modal>
  )
}
