import type { Cents } from './money'
import type { ISODate, Month } from './months'

// Inputs belong to ONE authenticated user. Ownership and database IDs are mapped
// at the data boundary; these pure functions do not replace server-side RLS.
export interface InstallmentPlan {
  readonly id: string
  readonly cardId: string | null
  readonly description: string
  readonly installmentAmount: Cents
  readonly finalAdjustment: Cents
  readonly totalInstallments: number
  readonly firstMonth: Month
  readonly categoryId?: string | null
  /** Bought by the other person who uses the cards. */
  readonly forOther?: boolean
  /** Bought by someone in the owner's list; never with forOther. */
  readonly personId?: string | null
}

export interface InstallmentPayment {
  readonly planId: string
  readonly month: Month
  readonly paidOn: ISODate
  readonly source: 'manual' | 'invoice'
  readonly invoiceId: string | null
}

export interface Subscription {
  readonly id: string
  readonly cardId: string | null
  readonly amount: Cents
  readonly active: boolean
  readonly categoryId?: string | null
  /** When it started (optional; without it, it counts in every month). */
  readonly startedOn?: ISODate | null
  /** The first invoice month it is in, from startedOn and the card's closing. */
  readonly firstMonth?: Month | null
}

export interface Invoice {
  readonly id: string
  readonly cardId: string
  readonly month: Month
  readonly otherAmount: Cents
  readonly estimated: boolean
  readonly paid: boolean
  readonly paidOn: ISODate | null
  readonly closedTotal: Cents | null
  readonly note: string | null
  /**
   * The whole invoice at the bank (the owner's use and the other person's),
   * from Open Finance or typed. Never changes the owner's numbers.
   */
  readonly bankTotal?: Cents | null
  /** Set by hand over it, when the bank's is late; bankTotal stays as it came. */
  readonly bankTotalManual?: Cents | null
}

export interface InvoiceExpense {
  readonly invoiceId: string
  readonly amount: Cents
  readonly categoryId?: string | null
  /** Bought by the other person who uses the cards. */
  readonly forOther?: boolean
  /** Bought by someone in the owner's list; never with forOther. */
  readonly personId?: string | null
}

export interface Income {
  readonly month: Month
  readonly description: string
  readonly amount: Cents
  /** 'from_other': money the other person sent back for their part. */
  readonly kind: 'normal' | 'carryover' | 'from_other'
  /** Money sent back by someone in the owner's list, not the other person. */
  readonly personId?: string | null
  /** Money sent back for one invoice ("Pai pagou" card by card). */
  readonly invoiceId?: string | null
  readonly sortOrder: number
}

export interface Bill {
  readonly month: Month
  readonly description: string
  readonly amount: Cents
  readonly paid: boolean
  readonly paidOn: ISODate | null
  readonly sortOrder: number
  readonly categoryId?: string | null
  /** Where it is paid from: a bank key or 'cash'. */
  readonly paidFrom?: string | null
  /** Automatic debit: the day it is paid by itself (null when off). */
  readonly autoDebitDay?: number | null
  /** A Pix (or cash) the owner paid for the other person, to be sent back. */
  readonly forOther?: boolean
  /** The same for someone in the owner's list; never with forOther. */
  readonly personId?: string | null
  /** The day it was sent back; until then it is out of the owner's money. */
  readonly paidBackOn?: ISODate | null
}

export interface InvoiceContext {
  readonly plans: readonly InstallmentPlan[]
  readonly payments: readonly InstallmentPayment[]
  readonly subscriptions: readonly Subscription[]
  readonly expenses: readonly InvoiceExpense[]
  /**
   * Only for the owner: someone else ("Pai") uses the cards, any of them. Their
   * part of an invoice is what was marked theirs.
   */
  readonly otherPerson?: string | null
  /**
   * Invoices of months before this one (the owner's, from before Open Finance
   * brought each purchase) also give the other person the rest of the bank
   * total: bank total minus the owner's part.
   */
  readonly otherBankUntil?: Month | null
  /**
   * Profile "Pai": the month's outflows seen as the other person's (their
   * purchases, plans and the rest of the invoices), not the owner's.
   */
  readonly viewAs?: 'owner' | 'other'
  /** Someone in the owner's list: the month's outflows seen as theirs. */
  readonly viewPerson?: string | null
}

export interface FinancialData extends InvoiceContext {
  readonly incomes: readonly Income[]
  readonly bills: readonly Bill[]
  readonly invoices: readonly Invoice[]
}
