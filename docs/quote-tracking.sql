-- Run after quotes.sql. Existing references stay unchanged.
begin;

-- Keep just the issued references so deleting or renaming a quote can't
-- cause its number to be issued a second time.
create table if not exists public.quote_numbers (
  quote_number text primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists quote_numbers_company_idx
  on public.quote_numbers (company_id, created_at desc, quote_number);
alter table public.quote_numbers enable row level security;
revoke all on public.quote_numbers from public, anon, authenticated, service_role;
grant select, insert (company_id, quote_number) on public.quote_numbers to authenticated, service_role;

drop policy if exists "Read references for visible companies" on public.quote_numbers;
create policy "Read references for visible companies" on public.quote_numbers
  for select to authenticated using (
    exists (select from public.companies c where c.id = quote_numbers.company_id)
  );
drop policy if exists "Record issued references" on public.quote_numbers;
create policy "Record issued references" on public.quote_numbers
  for insert to authenticated with check (
    exists (select from public.quotes q where q.company_id = quote_numbers.company_id
      and q.quote_number = quote_numbers.quote_number)
  );

create or replace function public.remember_quote_number()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.quote_number is distinct from old.quote_number then
    insert into public.quote_numbers (company_id, quote_number)
      values (new.company_id, new.quote_number);
  end if;
  return new;
end;
$$;
revoke all on function public.remember_quote_number() from public, anon, authenticated;
drop trigger if exists remember_quote_number on public.quotes;
create trigger remember_quote_number after insert or update of quote_number on public.quotes
  for each row execute function public.remember_quote_number();

insert into public.quote_numbers (company_id, quote_number, created_at)
  select company_id, quote_number, created_at from public.quotes
  on conflict (quote_number) do nothing;

-- Compass verifies the Microsoft administrator group on every read and write.
-- The browser's database role has no access, even via a join from quotes.
create table if not exists public.quote_profits (
  quote_id uuid primary key references public.quotes(id) on delete cascade,
  amount numeric(12,2) not null check (amount <> 'NaN'::numeric),
  updated_by uuid not null,
  updated_at timestamptz not null default now()
);
alter table public.quote_profits enable row level security;
revoke all on public.quote_profits from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.quote_profits to service_role;

-- Save the two records together. An error must never leave an issued quote
-- without the forecast the administrator entered.
create or replace function public.record_quote_with_profit(p_quote jsonb, p_amount numeric, p_actor uuid)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  issued_id uuid;
begin
  insert into public.quotes (company_id, contact_id, deal_id, quote_number, one_off_value,
    subscription_value, issued_on, chase_due_date, notes, created_by)
  values ((p_quote->>'company_id')::uuid, (p_quote->>'contact_id')::uuid, (p_quote->>'deal_id')::uuid,
    btrim(p_quote->>'quote_number'), (p_quote->>'one_off_value')::numeric,
    (p_quote->>'subscription_value')::numeric, (p_quote->>'issued_on')::date,
    (p_quote->>'chase_due_date')::date, p_quote->>'notes', p_actor)
  returning id into issued_id;
  insert into public.quote_profits (quote_id, amount, updated_by) values (issued_id, p_amount, p_actor);
  return issued_id;
end;
$$;
revoke all on function public.record_quote_with_profit(jsonb, numeric, uuid) from public, anon, authenticated;
grant execute on function public.record_quote_with_profit(jsonb, numeric, uuid) to service_role;
notify pgrst, 'reload schema';
commit;
