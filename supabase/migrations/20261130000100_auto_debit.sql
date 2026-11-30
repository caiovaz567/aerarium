-- Automatic debits: a bill paid by itself on its day (from the bank in
-- paid_from), and cards whose invoice the bank debits on the due date. Only
-- adds columns, empty or off in every row: nothing that exists changes.
alter table public.bills
  add column auto_debit_day smallint
    check (auto_debit_day between 1 and 31);
alter table public.cards
  add column auto_debit boolean not null default false;
