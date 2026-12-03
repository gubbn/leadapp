-- Apply after the base CRM schema and docs/warranties.sql.
begin;

create table if not exists public.maintenance_visits (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  visit_date date not null,
  details text check (char_length(details) <= 240),
  planned boolean not null default false
);

alter table public.maintenance_visits
  alter column visit_date drop not null,
  add column if not exists planned_for date check (planned_for is null or planned),
  add column if not exists frequency text check (frequency in ('weekly', 'monthly', 'quarterly', 'yearly')),
  add column if not exists last_visit_date date constraint maintenance_visits_schedule_check check (
    (frequency is null and last_visit_date is null and visit_date is not null)
    or (frequency is not null and last_visit_date is not null and visit_date is null)
  ),
  add column if not exists next_visit_date date generated always as (
    case frequency
      when 'weekly' then last_visit_date + 7
      when 'monthly' then (last_visit_date + interval '1 month')::date
      when 'quarterly' then (last_visit_date + interval '3 months')::date
      when 'yearly' then (last_visit_date + interval '1 year')::date
      else visit_date
    end
  ) stored;

create index if not exists maintenance_visits_company_next_date_idx
  on public.maintenance_visits(company_id, next_visit_date, id);
create index if not exists maintenance_visits_next_date_idx
  on public.maintenance_visits(next_visit_date, id);
create index if not exists maintenance_visits_booked_date_idx
  on public.maintenance_visits ((coalesce(planned_for, next_visit_date)));

create or replace function public.reset_recurring_maintenance_stamp()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.frequency is distinct from new.frequency or old.last_visit_date is distinct from new.last_visit_date then
    new.planned := false;
  end if;
  if not new.planned then
    new.planned_for := null;
  end if;
  return new;
end;
$$;

revoke all on function public.reset_recurring_maintenance_stamp() from public, anon, authenticated;

drop trigger if exists reset_recurring_maintenance_stamp on public.maintenance_visits;
create trigger reset_recurring_maintenance_stamp
  before update of frequency, last_visit_date, planned, planned_for on public.maintenance_visits
  for each row
  execute function public.reset_recurring_maintenance_stamp();

alter table public.maintenance_visits enable row level security;
revoke all on table public.maintenance_visits from public, anon, authenticated;
grant select on table public.maintenance_visits to authenticated, service_role;
grant insert (company_id, visit_date, details, planned, planned_for, frequency, last_visit_date),
  update (visit_date, details, planned, planned_for, frequency, last_visit_date)
  on table public.maintenance_visits to authenticated;

drop policy if exists "Read visits for visible companies" on public.maintenance_visits;
create policy "Read visits for visible companies" on public.maintenance_visits
  for select to authenticated
  using (exists (select 1 from public.companies where companies.id = maintenance_visits.company_id));

drop policy if exists "Add visits for visible companies" on public.maintenance_visits;
create policy "Add visits for visible companies" on public.maintenance_visits
  for insert to authenticated
  with check (exists (select 1 from public.companies where companies.id = maintenance_visits.company_id));

drop policy if exists "Update visits for visible companies" on public.maintenance_visits;
create policy "Update visits for visible companies" on public.maintenance_visits
  for update to authenticated
  using (exists (select 1 from public.companies where companies.id = maintenance_visits.company_id))
  with check (exists (select 1 from public.companies where companies.id = maintenance_visits.company_id));

create table if not exists public.customer_digest_deliveries (
  week_of date primary key,
  status text not null default 'claimed' check (status in ('claimed', 'accepted', 'failed')),
  attempted_at timestamptz not null default now()
);

alter table public.customer_digest_deliveries enable row level security;
revoke all on table public.customer_digest_deliveries from public, anon, authenticated;
grant select, insert, update on table public.customer_digest_deliveries to service_role;

create or replace function public.customer_digest_items(start_date date, end_date date)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'warranties', coalesce((
      select jsonb_agg(row_to_json(w) order by w.expiry_date, w.customer_name, w.product_name)
      from (
        select customer_name, product_name, expiry_date, action_status
        from public.warranties
        where expiry_date between start_date and end_date
      ) w
    ), '[]'::jsonb),
    'visits', coalesce((
      select jsonb_agg(row_to_json(v) order by coalesce(v.planned_for, v.visit_date), v.company_name, v.company_id)
      from (
        select c.company_name, mv.company_id, mv.next_visit_date as visit_date, mv.frequency, mv.details, mv.planned, mv.planned_for
        from public.maintenance_visits mv
        join public.companies c on c.id = mv.company_id
        where coalesce(mv.planned_for, mv.next_visit_date) between start_date and end_date
      ) v
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.customer_digest_items(date, date) from public, anon, authenticated;
grant execute on function public.customer_digest_items(date, date) to service_role;

notify pgrst, 'reload schema';
commit;
