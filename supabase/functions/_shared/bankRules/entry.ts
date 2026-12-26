// What the MCP server takes from the app, so the bank import, a new month
// and an installment purchase have one set of rules. Bundled into ../bankRules.gen.js by `npm run mcp:rules` (Deno does
// not resolve the app's imports).
export {
  bankOps,
  importInput,
  importSummary,
  planSync,
  syncFrom,
} from '../../../../src/data/bank'
export { loadFinance } from '../../../../src/data/finance'
export { billMonth } from '../../../../src/domain/bank'
export {
  compareBill,
  hideDocuments,
  openBillMonth,
} from '../../../../src/domain/bankBill'
export { editOps } from '../../../../src/data/editOps'
export { normalizeText } from '../../../../src/domain/categories'
export {
  dueDate,
  invoiceMonthForCard,
  subscriptionFirstMonth,
} from '../../../../src/domain/cardDates'
import { dateInSaoPaulo } from '../../../../src/domain/months'
export { invoiceTotals } from '../../../../src/domain/invoices'
export {
  createMonths,
  monthsUntil,
} from '../../../../src/features/meses/forecast'
export { buildLaunch } from '../../../../src/features/lancar/launch'
export { buildNewMonth } from '../../../../src/features/meses/monthView'
export { withClient } from './client'
export const today = () => dateInSaoPaulo(new Date())
