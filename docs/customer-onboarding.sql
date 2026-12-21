-- Run after the CRM and company tags scripts. One shared checklist per company.
begin;

create table if not exists public.customer_onboarding (
  company_id uuid primary key references public.companies(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete set null,
  customer_email text not null check (char_length(customer_email) between 3 and 254),
  engineer_email text not null check (char_length(engineer_email) between 3 and 254),
  target_date date not null,
  welcome text not null check (char_length(btrim(welcome)) between 1 and 5000),
  jobs text[] not null check (
    array_ndims(jobs) = 1 and cardinality(jobs) between 1 and 40
    and array_position(jobs, null) is null and char_length(array_to_string(jobs, '')) <= 9600
  ),
  completed integer[] not null default '{}',
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  welcome_status text not null default 'pending'
    check (welcome_status in ('pending', 'sending', 'accepted', 'failed')),
  welcome_attempted_at timestamptz,
  checklist_status text not null default 'pending'
    check (checklist_status in ('pending', 'sending', 'accepted', 'failed')),
  checklist_attempted_at timestamptz,
  check (lower(customer_email) <> lower(engineer_email))
);

create index if not exists customer_onboarding_contact_idx on public.customer_onboarding(contact_id);
create index if not exists customer_onboarding_creator_idx on public.customer_onboarding(created_by);

alter table public.customer_onboarding enable row level security;
revoke all on public.customer_onboarding from public, anon, authenticated, service_role;
grant select, insert (company_id, contact_id, customer_email, engineer_email, target_date, welcome, jobs),
  update (completed) on public.customer_onboarding to authenticated;
-- Only the server can claim an email or record Microsoft 365 acceptance.
grant select (company_id, welcome_status, welcome_attempted_at, checklist_status, checklist_attempted_at),
  update (welcome_status, welcome_attempted_at, checklist_status, checklist_attempted_at)
  on public.customer_onboarding to service_role;

drop policy if exists "Read onboarding for visible companies" on public.customer_onboarding;
create policy "Read onboarding for visible companies" on public.customer_onboarding
  for select to authenticated using (
    exists (select 1 from public.companies c where c.id = customer_onboarding.company_id)
  );

drop policy if exists "Start onboarding for customer contacts" on public.customer_onboarding;
create policy "Start onboarding for customer contacts" on public.customer_onboarding
  for insert to authenticated with check (
    exists (
      select 1 from public.companies c join public.contacts p on p.company_id = c.id
      where c.id = customer_onboarding.company_id and p.id = customer_onboarding.contact_id
        and (c.relationship_status in ('customer', 'won') or c.tags @> array['#customer']::text[])
        and not coalesce(c.dnc, false) and p.is_active and not coalesce(p.dnc, false)
        and lower(btrim(p.email)) = customer_onboarding.customer_email
    )
  );

drop policy if exists "Check jobs for visible companies" on public.customer_onboarding;
create policy "Check jobs for visible companies" on public.customer_onboarding
  for update to authenticated
  using (exists (select 1 from public.companies c where c.id = customer_onboarding.company_id))
  with check (exists (select 1 from public.companies c where c.id = customer_onboarding.company_id));

-- Apply only the clicked job to the latest row so different engineers can work together.
create or replace function public.set_onboarding_job(p_company uuid, p_index integer, p_done boolean)
returns boolean language sql security invoker set search_path = '' as $$
  update public.customer_onboarding
  set completed = case when p_done
    then array_append(array_remove(completed, p_index), p_index)
    else array_remove(completed, p_index) end
  where company_id = p_company and p_index between 0 and cardinality(jobs) - 1
    and p_done is not null
  returning true;
$$;
revoke all on function public.set_onboarding_job(uuid, integer, boolean) from public, anon;
grant execute on function public.set_onboarding_job(uuid, integer, boolean) to authenticated;

commit;
