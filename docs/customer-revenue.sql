-- Financial data is only accessible through Compass administrator actions.
begin;
create table if not exists public.customer_revenue (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  cycle text not null check (cycle in ('monthly','annual','one-off')),
  quantity integer not null check (quantity between 1 and 100000),
  cost_pence bigint not null check (cost_pence between 0 and 999999999),
  price_pence bigint not null check (price_pence between 0 and 999999999),
  first_month date not null check (extract(day from first_month) = 1),
  last_month date constraint customer_revenue_check check (
    last_month is null or (cycle <> 'one-off' and extract(day from last_month) = 1 and last_month >= first_month)
  ),
  updated_by uuid references auth.users(id) on delete set null,
  revision uuid not null default gen_random_uuid()
);
create index if not exists customer_revenue_company on public.customer_revenue(company_id);
alter table public.customer_revenue enable row level security;
revoke all on public.customer_revenue from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.customer_revenue to service_role;
notify pgrst,'reload schema';
commit;
