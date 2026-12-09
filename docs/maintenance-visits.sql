-- Apply after the base CRM schema, docs/warranties.sql, and docs/warranty-customers.sql.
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

-- A recurring schedule can have a first due date before any visit has taken place.
-- Replace the generated column once to support that and completed one-off visits.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'maintenance_visits' and column_name = 'warranty_id'
  ) then
    alter table public.maintenance_visits
      add column warranty_id uuid unique references public.warranties(id) on delete cascade,
      drop constraint maintenance_visits_schedule_check,
      drop column next_visit_date;

    alter table public.maintenance_visits
      add constraint maintenance_visits_schedule_check check (
        visit_date is not null or (frequency is not null and last_visit_date is not null)
      ),
      add column next_visit_date date generated always as (
        coalesce(case frequency
          when 'weekly' then last_visit_date + 7
          when 'monthly' then (last_visit_date + interval '1 month')::date
          when 'quarterly' then (last_visit_date + interval '3 months')::date
          when 'yearly' then (last_visit_date + interval '1 year')::date
        end, visit_date)
      ) stored;
  end if;
end;
$$;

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
grant select, insert on table public.maintenance_visits to service_role;
grant select on table public.maintenance_visits to authenticated;
grant insert (company_id, warranty_id, visit_date, details, planned, planned_for, frequency, last_visit_date),
  update (visit_date, details, planned, planned_for, frequency, last_visit_date)
  on table public.maintenance_visits to authenticated;

drop policy if exists "Read visits for visible companies" on public.maintenance_visits;
create policy "Read visits for visible companies" on public.maintenance_visits
  for select to authenticated
  using (exists (select 1 from public.companies where companies.id = maintenance_visits.company_id));

drop policy if exists "Add visits for visible companies" on public.maintenance_visits;
create policy "Add visits for visible companies" on public.maintenance_visits
  for insert to authenticated
  with check (
    exists (select 1 from public.companies where companies.id = maintenance_visits.company_id)
    and (warranty_id is null or exists (
      select 1 from public.warranties
      where warranties.id = maintenance_visits.warranty_id and warranties.company_id = maintenance_visits.company_id
    ))
  );

drop policy if exists "Update visits for visible companies" on public.maintenance_visits;
create policy "Update visits for visible companies" on public.maintenance_visits
  for update to authenticated
  using (exists (select 1 from public.companies where companies.id = maintenance_visits.company_id))
  with check (exists (select 1 from public.companies where companies.id = maintenance_visits.company_id));

create or replace function public.schedule_warranty_maintenance()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.company_id is not null then
    return new;
  end if;

  insert into public.maintenance_visits (company_id, warranty_id, visit_date, frequency, details)
  values (
    new.company_id,
    new.id,
    ((new.created_at at time zone 'Europe/London')::date + interval '1 year')::date,
    'yearly',
    left(concat_ws(' · ', new.product_name, nullif(new.serial_number, '')), 240)
  ) on conflict (warranty_id) do nothing;

  return new;
end;
$$;

revoke all on function public.schedule_warranty_maintenance() from public, anon, authenticated;
drop trigger if exists schedule_warranty_maintenance on public.warranties;
create trigger schedule_warranty_maintenance
  after insert or update of company_id on public.warranties
  for each row when (new.company_id is not null)
  execute function public.schedule_warranty_maintenance();

create table if not exists public.maintenance_visit_history (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  maintenance_visit_id uuid references public.maintenance_visits(id) on delete set null,
  completed_on date not null,
  frequency text check (frequency in ('weekly', 'monthly', 'quarterly', 'yearly')),
  details text check (char_length(details) <= 240),
  unique (maintenance_visit_id, completed_on)
);

create index if not exists maintenance_visit_history_company_date_idx
  on public.maintenance_visit_history(company_id, completed_on desc, id);

alter table public.maintenance_visit_history enable row level security;
revoke all on table public.maintenance_visit_history from public, anon, authenticated;
grant select, insert on table public.maintenance_visit_history to authenticated, service_role;

drop policy if exists "Read history for visible companies" on public.maintenance_visit_history;
create policy "Read history for visible companies" on public.maintenance_visit_history
  for select to authenticated
  using (exists (select 1 from public.companies where companies.id = maintenance_visit_history.company_id));

drop policy if exists "Add history for visible visits" on public.maintenance_visit_history;
create policy "Add history for visible visits" on public.maintenance_visit_history
  for insert to authenticated
  with check (exists (
    select 1 from public.maintenance_visits as visit
    where visit.id = maintenance_visit_history.maintenance_visit_id
      and visit.company_id = maintenance_visit_history.company_id
      and visit.last_visit_date = maintenance_visit_history.completed_on
  ));

insert into public.maintenance_visit_history (company_id, maintenance_visit_id, completed_on, frequency, details)
select company_id, id, last_visit_date, frequency, details
from public.maintenance_visits
where last_visit_date is not null
on conflict (maintenance_visit_id, completed_on) do nothing;

create or replace function public.save_maintenance_visit_history()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.last_visit_date is not distinct from new.last_visit_date then
    return new;
  end if;

  insert into public.maintenance_visit_history (company_id, maintenance_visit_id, completed_on, frequency, details)
  values (new.company_id, new.id, new.last_visit_date, new.frequency, new.details)
  on conflict (maintenance_visit_id, completed_on) do nothing;

  return new;
end;
$$;

revoke all on function public.save_maintenance_visit_history() from public, anon, authenticated;
drop trigger if exists save_maintenance_visit_history on public.maintenance_visits;
create trigger save_maintenance_visit_history
  after insert or update of last_visit_date on public.maintenance_visits
  for each row when (new.last_visit_date is not null)
  execute function public.save_maintenance_visit_history();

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
          and (mv.frequency is not null or mv.last_visit_date is null)
      ) v
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.customer_digest_items(date, date) from public, anon, authenticated;
grant execute on function public.customer_digest_items(date, date) to service_role;

notify pgrst, 'reload schema';
commit;
