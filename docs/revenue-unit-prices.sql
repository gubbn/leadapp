-- Apply after product-expiries.sql. Use the same precision, discount range
-- and unknown-cost handling for customer entries and linked quote items.
begin;
set local lock_timeout = '5s';
alter table public.customer_revenue
  drop constraint if exists customer_revenue_name_check,
  drop constraint if exists customer_revenue_cost_pence_check,
  drop constraint if exists customer_revenue_price_pence_check,
  alter column cost_pence type numeric(14,4),
  alter column cost_pence drop not null,
  alter column price_pence type numeric(14,4);
alter table public.customer_revenue
  add constraint customer_revenue_name_check check (char_length(btrim(name)) between 1 and 200),
  add constraint customer_revenue_cost_pence_check check (cost_pence between 0 and 1000000000),
  add constraint customer_revenue_price_pence_check check (price_pence between -1000000000 and 1000000000);
notify pgrst, 'reload schema';
commit;
