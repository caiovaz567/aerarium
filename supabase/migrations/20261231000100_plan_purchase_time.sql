-- When an installment purchase was made, with the time, like every other
-- purchase (invoice_expenses.occurred_at). Only adds a column, empty in every
-- row: what exists does not change.
alter table public.installment_plans
  add column occurred_at timestamptz;
