-- The owner has all it takes to do this themselves (RLS on people and shares):
-- no function goes around it.
alter function private.person_leaves() security invoker;

-- Like purchases and installments: checked at the end, so deleting an account
-- can take the person and what was paid for them in any order.
alter table public.bills
  drop constraint bills_person_fkey,
  add constraint bills_person_fkey foreign key (user_id, person_id)
    references public.people (user_id, id) deferrable initially deferred;
