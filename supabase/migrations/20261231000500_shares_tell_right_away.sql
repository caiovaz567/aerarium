-- A saved copy is told to the other person's open app at once, so it does not
-- have to keep asking (Supabase Realtime). Row level security still decides who
-- hears it: only the owner and that person. Changes no data.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public' and tablename = 'shares'
    )
  then
    alter publication supabase_realtime add table public.shares;
  end if;
end $$;
