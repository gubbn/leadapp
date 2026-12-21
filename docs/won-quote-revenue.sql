-- Apply after quotes.sql, quote-win-values.sql, quote-tracking.sql and customer-revenue.sql.
-- Manual revenue stays independent. No attempt to infer historic costs from quote notes.
begin;

create table if not exists public.quote_revenue_items (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null references public.quotes(id) on delete cascade,
  line_number integer not null check (line_number > 0),
  unique (quote_id, line_number),
  name text not null check (char_length(btrim(name)) between 1 and 200),
  quantity integer not null check (quantity between 1 and 100000),
  -- Four decimal places in pence retain all six decimals in the builder's GBP unit prices.
  cost_pence numeric(14,4) check (cost_pence between 0 and 1000000000),
  price_pence numeric(14,4) not null check (price_pence between -1000000000 and 1000000000),
  term integer not null check (term in (1,12,24,36)),
  cycle text not null check (cycle in ('one-off','monthly','annual')),
  -- Null first_month means follow the quote's win date and original term.
  first_month date check (extract(day from first_month) = 1),
  last_month date check (first_month is not null and extract(day from last_month) = 1
    and last_month >= first_month and cycle <> 'one-off' or last_month is null),
  updated_by uuid references auth.users(id) on delete set null,
  revision uuid not null default gen_random_uuid()
);
alter table public.quote_revenue_items enable row level security;
revoke all on public.quote_revenue_items from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.quote_revenue_items to service_role;

-- One row per issued line. Both win paths, reversals and date corrections take
-- effect immediately without copying data on each status change.
create or replace view public.won_quote_revenue with (security_invoker = true) as
  select i.id, q.company_id, i.quote_id, q.quote_number, i.name, i.quantity,
    i.cost_pence, i.price_pence, i.cycle, i.revision,
    coalesce(i.first_month, date_trunc('month', q.won_on::timestamp)::date) as first_month,
    case when i.first_month is not null then i.last_month
      when i.term > 1 then (date_trunc('month', q.won_on::timestamp) + make_interval(months => i.term - 1))::date
    end as last_month
  from public.quote_revenue_items i join public.quotes q on q.id = i.quote_id
  where q.status = 'won' and q.won_on is not null;
revoke all on public.won_quote_revenue from public, anon, authenticated, service_role;
grant select on public.won_quote_revenue to service_role;

-- Keep the register, numbering, optional forecast and private lines atomic.
create or replace function public.record_builder_quote(p_quote jsonb, p_amount numeric, p_actor uuid, p_items jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  issued_id uuid;
  once_total numeric;
  monthly_total numeric;
begin
  if p_actor is null or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Missing quote details' using errcode = '22023';
  end if;
  if p_amount is not null then
    issued_id := public.record_quote_with_profit(p_quote, p_amount, p_actor);
  else
    insert into public.quotes (company_id, contact_id, deal_id, quote_number, one_off_value,
      subscription_value, issued_on, chase_due_date, notes, created_by)
    values ((p_quote->>'company_id')::uuid, (p_quote->>'contact_id')::uuid, (p_quote->>'deal_id')::uuid,
      btrim(p_quote->>'quote_number'), (p_quote->>'one_off_value')::numeric,
      (p_quote->>'subscription_value')::numeric, (p_quote->>'issued_on')::date,
      (p_quote->>'chase_due_date')::date, p_quote->>'notes', p_actor)
    returning id into issued_id;
  end if;

  insert into public.quote_revenue_items (quote_id, line_number, name, quantity, cost_pence,
    price_pence, term, cycle, updated_by)
  select issued_id, n, btrim(item->>'name'), (item->>'quantity')::integer, (item->>'cost')::numeric * 100,
    (item->>'price')::numeric * 100, (item->>'term')::integer,
    case when item->>'term' = '1' then 'one-off' else 'monthly' end, p_actor
  from jsonb_array_elements(p_items) with ordinality as lines(item, n);

  select coalesce(sum(round(price_pence * quantity)) filter (where term = 1), 0),
    coalesce(sum(round(price_pence * quantity)) filter (where term > 1), 0)
  into once_total, monthly_total from public.quote_revenue_items where quote_id = issued_id;
  if once_total <> (p_quote->>'one_off_value')::numeric * 100
    or monthly_total <> (p_quote->>'subscription_value')::numeric * 100 then
    raise exception 'Quote totals differ from items' using errcode = '22023';
  end if;
  return issued_id;
end;
$$;
revoke all on function public.record_builder_quote(jsonb, numeric, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.record_builder_quote(jsonb, numeric, uuid, jsonb) to service_role;
notify pgrst, 'reload schema';
commit;
