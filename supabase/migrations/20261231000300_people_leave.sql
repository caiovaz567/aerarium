-- Someone who paid everything back leaves the owner's list and stops seeing the
-- cards, but what they bought stays theirs: taking it away would change the
-- owner's past months. Adds a column, empty in every row.
alter table public.people add column archived_at timestamptz;
create policy people_own_update on public.people for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
-- Only this column: who they are linked to is the server's to say.
grant update (archived_at) on public.people to authenticated;

create function private.person_leaves() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.archived_at is not null and old.archived_at is null then
    delete from public.shares where owner_id = new.user_id and person_id = new.id;
    new.linked_user_id := null;
    new.accepted := false;
  end if;
  return new;
end $$;
revoke all on function private.person_leaves() from public, anon, authenticated;
create trigger person_leaves before update of archived_at on public.people
  for each row execute function private.person_leaves();

create or replace function private.my_people(p_me uuid)
returns table (id uuid, name text, username text, accepted boolean)
language sql stable set search_path = '' as $$
  select p.id, p.name, u.username, p.accepted
  from public.people p
  left join public.usernames u on u.user_id = p.linked_user_id
  where p.user_id = p_me and p.archived_at is null
  order by p.created_at, p.id
$$;

-- Added again, the same person comes back with their history.
create or replace function private.add_person(p_me uuid, p_username text)
returns text
language plpgsql set search_path = '' as $$
declare
  clean text := lower(ltrim(trim(p_username), '@'));
  target uuid;
begin
  select user_id into target from public.usernames where username = clean;
  if target is null then return 'not-found'; end if;
  if target = p_me then return 'self'; end if;
  if exists (
    select 1 from public.people where user_id = p_me and linked_user_id = target
  ) or exists (
    select 1 from public.shares where owner_id = p_me and viewer_id = target
  ) then
    return 'already';
  end if;
  update public.people set linked_user_id = target, accepted = false, archived_at = null
    where user_id = p_me and linked_user_id is null and name = clean;
  if not found then
    insert into public.people (user_id, name, linked_user_id)
      values (p_me, clean, target);
  end if;
  return 'ok';
end $$;
