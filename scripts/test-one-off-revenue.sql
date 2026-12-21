-- Run on the test database after the customer revenue scripts.
-- Copy CHECK constraints without foreign keys or customer data.
begin;
create temporary table billing_test (like public.customer_revenue including defaults including constraints) on commit drop;
insert into billing_test(company_id, name, cycle, quantity, cost_pence, price_pence, first_month, last_month, end_date)
values
  (gen_random_uuid(), 'Installation', 'one-off', 1, 2500, 4800, '2026-12-01', null, null),
  (gen_random_uuid(), 'Device', 'one-off', 3, null, 1000.5, '2026-12-01', null, '2027-06-15'),
  (gen_random_uuid(), 'Support', 'monthly', 1, 0, 100, '2026-12-01', '2027-04-01', null),
  (gen_random_uuid(), 'Renewal', 'annual', 1, 0, 100, '2026-12-01', null, null);
do $$
begin
  begin
    update billing_test set last_month = first_month where cycle = 'one-off';
    raise exception 'One-off charges must not accept a recurring last month';
  exception when check_violation then null;
  end;
  begin
    update billing_test set last_month = '2026-11-01' where cycle = 'monthly';
    raise exception 'A recurring schedule must not end before it starts';
  exception when check_violation then null;
  end;
  begin
    update billing_test set last_month = '2027-01-02' where cycle = 'annual';
    raise exception 'A recurring last month must start on day one';
  exception when check_violation then null;
  end;
end
$$;
rollback;
