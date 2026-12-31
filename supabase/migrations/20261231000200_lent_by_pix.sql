-- A Pix (or cash) paid for someone else: it leaves the owner's money and comes
-- back when they send it. Each one says by itself whose it is and when it came
-- back. Only adds columns, empty or off in every row, so no total changes: the
-- month summary leaves out what already came back, and nothing has yet.
alter table public.bills
  add column for_other boolean not null default false,
  add column person_id uuid,
  add column paid_back_on date,
  add constraint bills_person_fkey foreign key (user_id, person_id)
    references public.people (user_id, id),
  add constraint bills_one_owner check (not (for_other and person_id is not null)),
  add constraint bills_paid_back check (
    paid_back_on is null or for_other or person_id is not null
  );
create index bills_person_idx on public.bills (user_id, person_id)
  where person_id is not null;

create or replace view public.v_month_summary with (security_invoker = true) as
select m.id as month_id, m.user_id, m.ref,
  coalesce(i.amount, 0) as incomes,
  coalesce(b.amount, 0) + coalesce(f.amount, 0) + coalesce(p.amount, 0) as outflows,
  coalesce(i.amount, 0) - coalesce(b.amount, 0) - coalesce(f.amount, 0) - coalesce(p.amount, 0) as available,
  coalesce(b.unpaid, 0) + coalesce(f.unpaid, 0) + coalesce(p.unpaid, 0) as unpaid,
  case when coalesce(i.amount, 0) > 0 then
    (coalesce(b.amount, 0) + coalesce(f.amount, 0) + coalesce(p.amount, 0)) / i.amount
    else null end as committed_ratio
from public.months m
left join (select month_id, user_id, sum(amount) as amount from public.incomes
  where removed_at is null and kind <> 'from_other' group by month_id, user_id) i
  on i.month_id = m.id and i.user_id = m.user_id
left join (select month_id, user_id, sum(amount) as amount, sum(amount) filter (where not paid) as unpaid
  from public.bills where removed_at is null and paid_back_on is null group by month_id, user_id) b on b.month_id = m.id and b.user_id = m.user_id
left join (select month_id, user_id, sum(mine) as amount, sum(mine) filter (where not paid) as unpaid
  from public.v_invoice_totals group by month_id, user_id) f on f.month_id = m.id and f.user_id = m.user_id
left join (select month, user_id, sum(amount) as amount, sum(amount) filter (where not paid) as unpaid
  from public.v_installment_schedule where card_id is null and not for_other and person_id is null group by month, user_id) p
  on p.month = m.ref and p.user_id = m.user_id;
