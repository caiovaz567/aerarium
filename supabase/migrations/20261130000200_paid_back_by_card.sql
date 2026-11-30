-- "Pai pagou" card by card: money sent back can say which invoice it paid.
-- Only adds a column, empty in every row: what was sent back stays the same.
alter table public.incomes
  add column invoice_id uuid,
  add constraint incomes_invoice_fkey foreign key (invoice_id, user_id)
    references public.invoices (id, user_id)
    on delete set null (invoice_id),
  add constraint incomes_invoice_paid_back
    check (invoice_id is null or kind = 'from_other');
create index incomes_invoice_idx on public.incomes (user_id, invoice_id)
  where invoice_id is not null;
