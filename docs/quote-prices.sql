-- Hosted storage. Only the application server may read or append revisions.
begin;

create table if not exists public.quote_price_changes (
  product_id text not null check (product_id ~ '^[a-f0-9]{12}$'),
  revision integer not null check (revision > 0),
  prices jsonb not null check (jsonb_typeof(prices) = 'object' and prices ?& array['cost','sell','term','multiplier','offer']),
  checked date,
  changed_at timestamptz not null default now(),
  changed_by uuid not null,
  primary key (product_id, revision)
);
alter table public.quote_price_changes enable row level security;
revoke all on table public.quote_price_changes from public, anon, authenticated, service_role;
grant select, insert on table public.quote_price_changes to service_role;

create or replace view public.current_quote_prices with (security_invoker = true) as
  select distinct on (product_id) product_id, revision, prices, checked, changed_at, changed_by
  from public.quote_price_changes
  order by product_id, revision desc;

revoke all on public.current_quote_prices from public, anon, authenticated, service_role;
grant select on public.current_quote_prices to service_role;
notify pgrst, 'reload schema';
commit;
