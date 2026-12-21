-- Apply after customer-revenue.sql and won-quote-revenue.sql. No existing dates are overwritten.
begin;
alter table public.customer_revenue add column if not exists end_date date;
alter table public.quote_revenue_items add column if not exists end_date date;

-- An exact end date overrides the last billing month for subscriptions.
-- A one-off can expire, but is still charged just once.
create or replace view public.won_quote_revenue with (security_invoker = true) as
  select i.id, q.company_id, i.quote_id, q.quote_number, i.name, i.quantity,
    i.cost_pence, i.price_pence, i.cycle, i.revision,
    coalesce(i.first_month, date_trunc('month', q.won_on::timestamp)::date) as first_month,
    case when i.cycle = 'one-off' then null
      when i.end_date is not null then date_trunc('month', i.end_date::timestamp)::date
      when i.first_month is not null then i.last_month
      when i.term > 1 then (date_trunc('month', q.won_on::timestamp) + make_interval(months => i.term - 1))::date
    end as last_month, i.end_date
  from public.quote_revenue_items i join public.quotes q on q.id = i.quote_id
  where q.status = 'won' and q.won_on is not null;
revoke all on public.won_quote_revenue from public, anon, authenticated, service_role;
grant select on public.won_quote_revenue to service_role;

-- Legacy month-only ends and fixed terms expire on the last day billed.
-- The digest and Today never need to query financial columns.
create or replace view public.customer_product_expiries with (security_invoker = true) as
  select r.id, r.company_id, c.company_name as customer_name, r.name as product_name,
    coalesce(r.end_date, (r.last_month + interval '1 month' - interval '1 day')::date) as expiry_date
  from public.customer_revenue r join public.companies c on c.id = r.company_id
  where (c.relationship_status in ('customer','won') or c.tags @> array['#customer']::text[])
    and (r.end_date is not null or r.last_month is not null)
  union all
  select r.id, r.company_id, c.company_name, r.name,
    coalesce(r.end_date, (r.last_month + interval '1 month' - interval '1 day')::date)
  from public.won_quote_revenue r join public.companies c on c.id = r.company_id
  where r.end_date is not null or r.last_month is not null;
revoke all on public.customer_product_expiries from public, anon, authenticated, service_role;
grant select on public.customer_product_expiries to service_role;
notify pgrst, 'reload schema';
commit;
