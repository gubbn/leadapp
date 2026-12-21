-- Existing installations. One-off charges have no recurring last month.
-- Their optional expiry is tracked independently in end_date.
begin;
set local lock_timeout = '5s';
alter table public.customer_revenue
  drop constraint customer_revenue_check,
  add constraint customer_revenue_check check (
    last_month is null or (cycle <> 'one-off' and extract(day from last_month) = 1 and last_month >= first_month)
  );
commit;
