-- psql, disposable Supabase database ONLY. Stop if the CRM already exists.
\set ON_ERROR_STOP on
create table public.companies(id uuid primary key, company_name text, tags text[] default '{}');
create table public.contacts(id uuid primary key, company_id uuid references companies);
create table public.deals(id uuid primary key, company_id uuid references companies, primary_contact_id uuid references contacts);
create table public.crm_tasks(id uuid primary key, company_id uuid, contact_id uuid, deal_id uuid);
create table public.crm_activities(id uuid primary key, company_id uuid, summary text not null);
create table public.campaign_companies(id uuid primary key, company_id uuid, contact_id uuid);
create table public.campaign_targets(id uuid primary key, contact_id uuid);
create table public.quotes(id uuid primary key, company_id uuid, contact_id uuid, deal_id uuid);
create table public.quote_nurture_attempts(quote_id uuid);
create table public.warranties(company_id uuid, customer_name text, product_name text, expiry_date date, action_status text);
create table public.maintenance_visits(company_id uuid, next_visit_date date, frequency text,
  details text, planned boolean, planned_for date, last_visit_date date);
create view public.mail_merge_export as select * from public.companies;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant select on all tables in schema public to service_role;
alter table public.companies enable row level security;
create policy "Existing CRM" on public.companies for all to authenticated using (true) with check (true);

\ir ../docs/internal-companies.sql
\ir ../docs/internal-companies.sql

begin;
insert into public.companies values
  ('00000000-0000-0000-0000-000000000001', 'Public', array['#internal-it']),
  ('00000000-0000-0000-0000-000000000002', 'Private', array['#customer','#internal-company']),
  ('00000000-0000-0000-0000-000000000003', 'Legacy', array[' ##Internal-Company ']);
insert into public.contacts select id, id from public.companies;
insert into public.deals select id, id, id from public.companies;
insert into public.crm_tasks select id, null, null, id from public.companies;
insert into public.crm_activities select id, id, 'Activity' from public.companies;
insert into public.crm_activities values(gen_random_uuid(), null, 'Removed #internal-company');
insert into public.campaign_companies select id, id, id from public.companies;
insert into public.campaign_targets select id, id from public.companies;
insert into public.quotes select id, id, id, id from public.companies;
insert into public.quote_nurture_attempts select id from public.quotes;
insert into public.warranties select id, company_name, 'Test', current_date, null from public.companies;
insert into public.warranties values (null, '  PRIVATE ', 'Old warranty', current_date, null),
  (null, 'Other', 'Public warranty', current_date, null);
insert into public.maintenance_visits(company_id, next_visit_date) select id, current_date from public.companies;

set local role authenticated;
set local request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","iss":"compass","compass_access":"entra","compass_admin":true}';
do $$
begin
  assert public.can_manage_internal_companies();
  assert (select count(*) = 3 from companies);
  assert (select count(*) = 5 from warranties);
  insert into internal_company_items(company_id, kind, name, expiry_date)
    select id, 'Contract', 'Licence', current_date from companies where company_name = 'Private';
  update internal_company_items set expiry_date = current_date + 1;
  assert (select expiry_date = current_date + 1 from internal_company_items);
  begin
    insert into internal_company_items(company_id, kind, name) select id, 'Service', 'Test' from companies where company_name = 'Public';
    raise exception 'Accepted an item for a standard company';
  exception when insufficient_privilege then null;
  end;
end $$;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","iss":"compass","compass_access":"entra","compass_admin":false,"user_metadata":{"compass_admin":true}}';
do $$
begin
  assert not public.can_manage_internal_companies();
  assert (select count(*) = 1 from companies);
  assert (select count(*) = 1 from contacts);
  assert (select count(*) = 1 from crm_tasks);
  assert (select count(*) = 1 from crm_activities);
  assert (select count(*) = 1 from campaign_companies);
  assert (select count(*) = 1 from campaign_targets);
  assert (select count(*) = 1 from quotes);
  assert (select count(*) = 1 from quote_nurture_attempts);
  assert (select count(*) = 2 from warranties);
  assert not exists (select from warranties where product_name = 'Old warranty');
  assert (select count(*) = 1 from mail_merge_export);
  assert not exists (select from internal_company_items);
  update internal_company_items set name = 'Tampered';
  assert not found;
  delete from internal_company_items;
  assert not found;
  update companies set tags = '{}' where company_name = 'Private';
  assert not found;
  begin
    update companies set tags = array['Internal-company'];
    raise exception 'Standard user could change visibility';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into companies values (gen_random_uuid(), 'Hidden', array['#internal-company']);
    raise exception 'Standard user could create an internal company';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into internal_company_items(company_id, kind, name)
      values ('00000000-0000-0000-0000-000000000002', 'Product', 'Test');
    raise exception 'Standard user could create an item';
  exception when insufficient_privilege then null;
  end;
end $$;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","user_metadata":{"compass_admin":true}}';
do $$ begin assert (select count(*) = 1 from companies); end $$;
set local role service_role;
do $$
declare report jsonb := public.customer_digest_items(current_date, current_date);
begin
  assert jsonb_array_length(report->'warranties') = 2;
  assert jsonb_array_length(report->'visits') = 1;
end $$;
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","iss":"compass","compass_access":"entra","compass_admin":true}';
do $$
begin
  update companies set tags = '{}' where company_name = 'Private';
  assert not exists (select from internal_company_items);
  update companies set tags = array['#internal-company'] where company_name = 'Private';
  delete from internal_company_items;
  assert found;
end $$;
rollback;
