-- Apply after docs/warranties.sql and the CRM company status and tags columns.
begin;

alter table public.warranties
  add column if not exists company_id uuid
    constraint warranties_company_id_fkey references public.companies(id) on delete set null,
  add column if not exists is_ad_hoc boolean not null default false,
  alter column customer_name drop not null;

alter table public.warranties drop constraint if exists warranties_customer_name_required;
alter table public.warranties
  add constraint warranties_customer_name_required check (is_ad_hoc or customer_name is not null);

create index if not exists warranties_company_expiry_idx
  on public.warranties(company_id, expiry_date, id);

create index if not exists companies_warranty_name_idx
  on public.companies (lower(btrim(company_name)));

-- Link a text-only warranty only when the CRM name identifies one company
-- and that company is on the customer list.
with customer_matches as (
  select lower(btrim(company_name)) as name, (array_agg(id))[1] as company_id
  from public.companies
  group by lower(btrim(company_name))
  having count(*) = 1
    and bool_or(relationship_status in ('customer', 'won') or '#customer' = any(tags))
)
update public.warranties as warranty
set company_id = customer_matches.company_id
from customer_matches
where warranty.company_id is null
  and not warranty.is_ad_hoc
  and lower(btrim(warranty.customer_name)) = customer_matches.name;

create or replace function public.link_imported_warranty_customer()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  select case when count(*) = 1
    and bool_or(relationship_status in ('customer', 'won') or '#customer' = any(tags))
    then (array_agg(id))[1] end
  into new.company_id
  from public.companies
  where lower(btrim(company_name)) = lower(btrim(new.customer_name));

  return new;
end;
$$;

revoke all on function public.link_imported_warranty_customer() from public, anon, authenticated;

drop trigger if exists link_imported_warranty_customer on public.warranties;
create trigger link_imported_warranty_customer
  before insert on public.warranties
  for each row when (new.company_id is null and not new.is_ad_hoc)
  execute function public.link_imported_warranty_customer();

notify pgrst, 'reload schema';
commit;
