-- Token material, limits and history never enter the Data API.
create table private.mcp_tokens (
  id uuid primary key,
  user_id uuid not null references auth.users on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  digest text not null check (digest ~ '^[0-9a-f]{64}$'),
  scopes text[] not null check (cardinality(scopes) > 0 and scopes <@ array['read','write','delete']),
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  unique (user_id, id)
);

create table private.mcp_limits (
  bucket text primary key,
  minute timestamptz not null,
  hits int not null
);

create table private.mcp_audit (
  id bigint generated always as identity primary key,
  at timestamptz not null default clock_timestamp(),
  user_id uuid references auth.users on delete cascade,
  token_id uuid,
  operation text not null,
  fields text[] not null,
  outcome text not null,
  before_state jsonb,
  after_state jsonb,
  key_hash text,
  request_hash text,
  receipt jsonb,
  check (token_id is null or user_id is not null),
  foreign key (user_id, token_id) references private.mcp_tokens (user_id, id) on delete cascade,
  unique (user_id, token_id, key_hash)
);
alter table private.mcp_tokens enable row level security;
alter table private.mcp_limits enable row level security;
alter table private.mcp_audit enable row level security;
revoke all on private.mcp_tokens, private.mcp_limits, private.mcp_audit
  from public, anon, authenticated, service_role;

-- Only transient counters and anonymous failures expire. Successful write
-- receipts must remain available for retries throughout a token's lifetime.
select cron.schedule('mcp-cleanup', '17 4 * * *', $job$
  delete from private.mcp_limits where minute < now() - interval '1 day';
  delete from private.mcp_audit where user_id is null and at < now() - interval '7 days';
$job$);

-- Keep the original row and composite FKs. PostgreSQL rechecks SELECT
-- visibility on UPDATE RETURNING, so let the removing transaction see
-- just that row. The existing owner policy remains mandatory.
do $$
declare t text;
begin
  foreach t in array array['bills','incomes','invoice_expenses'] loop
    execute format('alter table public.%I add column removed_at timestamptz', t);
    execute format($policy$
      create policy active_entries on public.%I as restrictive for all to authenticated
      using (removed_at is null or id::text = current_setting('aerarium.removing', true))
      with check (removed_at is null or id::text = current_setting('aerarium.removing', true))
    $policy$, t);
  end loop;
end $$;

-- Also exclude removed rows for maintenance and daily email queries that
-- run outside authenticated RLS. Preserve the existing splits and triggers.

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
      and i.bank_total is not null
    then greatest(coalesce(p.other, 0) + coalesce(e.other, 0),
      i.bank_total - coalesce(p.people, 0) - coalesce(e.people, 0) - greatest(0,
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
  from public.bills where removed_at is null group by month_id, user_id) b on b.month_id = m.id and b.user_id = m.user_id
left join (select month_id, user_id, sum(mine) as amount, sum(mine) filter (where not paid) as unpaid
  from public.v_invoice_totals group by month_id, user_id) f on f.month_id = m.id and f.user_id = m.user_id
left join (select month, user_id, sum(amount) as amount, sum(amount) filter (where not paid) as unpaid
  from public.v_installment_schedule where card_id is null and not for_other and person_id is null group by month, user_id) p
  on p.month = m.ref and p.user_id = m.user_id;

create or replace function private.invoice_payment() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare ref_month date; fixed numeric;
begin
  if tg_op = 'UPDATE' then
    if new.card_id is distinct from old.card_id or new.month_id is distinct from old.month_id then
      raise exception 'Cartao e mes de uma fatura nao podem mudar.' using errcode = '23514';
    end if;
    if new.other_amount is distinct from old.other_amount then new.estimated := false; end if;
    if old.paid and new.paid then
      new.closed_total := old.closed_total;
      new.paid_on := old.paid_on;
      return new;
    end if;
  end if;
  if not new.paid then
    new.closed_total := null;
    new.paid_on := null;
    return new;
  end if;
  select ref into ref_month from public.months where id = new.month_id and user_id = new.user_id;
  select coalesce(sum(amount), 0) into fixed from public.v_installment_schedule
    where card_id = new.card_id and user_id = new.user_id and month = ref_month;
  new.closed_total := fixed + new.other_amount
    + (select coalesce(sum(amount), 0) from public.subscriptions
       where card_id = new.card_id and user_id = new.user_id and active
         and (first_month is null or first_month <= ref_month))
    + (select coalesce(sum(amount), 0) from public.invoice_expenses where removed_at is null and invoice_id = new.id and user_id = new.user_id);
  new.paid_on := coalesce(new.paid_on, (now() at time zone 'America/Sao_Paulo')::date);
  return new;
end;
$$;
