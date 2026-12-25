-- The bank's total of an invoice, set by hand when the bank's own is late
-- (owner only). Kept apart: bank_total stays as the bank sent it, and clearing
-- this one brings it back.
alter table public.invoices
  add column bank_total_manual numeric(12,2) check (bank_total_manual >= 0),
  add column bank_total_reason text check (length(bank_total_reason) <= 200),
  add constraint bank_total_reason_needs_total
    check (bank_total_reason is null or bank_total_manual is not null);

-- Same view, with the total set by hand first. Only the split changes: the
-- owner's part never comes from the bank's total.
create or replace view public.v_invoice_totals with (security_invoker = true) as
select i.id as invoice_id, i.user_id, i.card_id, i.month_id, m.ref as month,
  coalesce(p.amount, 0) as installments_amount,
  coalesce(s.amount, 0) as subscriptions_amount,
  coalesce(e.amount, 0) as expenses_amount, i.other_amount,
  coalesce(p.amount, 0) + coalesce(s.amount, 0) + coalesce(e.amount, 0) + i.other_amount as calculated_total,
  case when i.paid then i.closed_total
    else coalesce(p.amount, 0) + coalesce(s.amount, 0) + coalesce(e.amount, 0) + i.other_amount end as total,
  i.paid, i.paid_on, i.estimated, i.closed_total,
  case when us.other_person is not null and m.ref < us.other_bank_until
      and coalesce(i.bank_total_manual, i.bank_total) is not null
    then greatest(coalesce(p.other, 0) + coalesce(e.other, 0),
      coalesce(i.bank_total_manual, i.bank_total) - coalesce(p.people, 0) - coalesce(e.people, 0) - greatest(0,
        case when i.paid then i.closed_total
          else coalesce(p.amount, 0) + coalesce(s.amount, 0) + coalesce(e.amount, 0) + i.other_amount end
        - coalesce(p.other, 0) - coalesce(e.other, 0)
        - coalesce(p.people, 0) - coalesce(e.people, 0)))
    else coalesce(p.other, 0) + coalesce(e.other, 0)
  end as other_share,
  greatest(0,
    case when i.paid then i.closed_total
      else coalesce(p.amount, 0) + coalesce(s.amount, 0) + coalesce(e.amount, 0) + i.other_amount end
    - coalesce(p.other, 0) - coalesce(e.other, 0)
    - coalesce(p.people, 0) - coalesce(e.people, 0)
  ) as mine,
  coalesce(p.people, 0) + coalesce(e.people, 0) as people_share
from public.invoices i
join public.months m on m.id = i.month_id and m.user_id = i.user_id
left join public.user_settings us on us.user_id = i.user_id
left join (
  select card_id, user_id, month, sum(amount) as amount,
    sum(amount) filter (where for_other) as other,
    sum(amount) filter (where person_id is not null) as people
  from public.v_installment_schedule group by card_id, user_id, month
) p on p.card_id = i.card_id and p.user_id = i.user_id and p.month = m.ref
left join lateral (
  select sum(sub.amount) as amount from public.subscriptions sub
  where sub.card_id = i.card_id and sub.user_id = i.user_id and sub.active
    and (sub.first_month is null or sub.first_month <= m.ref)
) s on true
left join (
  select invoice_id, user_id, sum(amount) as amount,
    sum(amount) filter (where for_other) as other,
    sum(amount) filter (where person_id is not null) as people
  from public.invoice_expenses where removed_at is null group by invoice_id, user_id
) e on e.invoice_id = i.id and e.user_id = i.user_id;
