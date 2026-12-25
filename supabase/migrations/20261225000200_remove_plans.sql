-- An installment purchase removed through the MCP is hidden, not deleted, like
-- the entries of 20261225000100_mcp.sql. Only adds: no plan has the mark, so
-- every schedule, invoice and month stays as it is.
alter table public.installment_plans add column removed_at timestamptz;

create policy active_entries on public.installment_plans as restrictive for all to authenticated
  using (removed_at is null or id::text = current_setting('aerarium.removing', true))
  with check (removed_at is null or id::text = current_setting('aerarium.removing', true));

-- Every total reads the plans through this view.
create or replace view public.v_installment_schedule with (security_invoker = true) as
select p.id as plan_id, p.user_id, p.card_id, p.description,
  (p.first_month + make_interval(months => n.number - 1))::date as month,
  n.number, p.total_installments,
  p.installment_amount + case when n.number = p.total_installments then p.final_adjustment else 0 end as amount,
  pay.id is not null as paid, pay.paid_on, pay.source, pay.invoice_id,
  p.for_other, p.person_id
from public.installment_plans p
cross join lateral generate_series(1, p.total_installments) as n(number)
left join public.installment_payments pay on pay.plan_id = p.id and pay.user_id = p.user_id
  and pay.month = (p.first_month + make_interval(months => n.number - 1))::date
where p.removed_at is null;
