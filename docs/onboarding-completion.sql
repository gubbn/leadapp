-- Apply after customer-onboarding.sql. Keep one record per company even for a
-- customer whose handover was completed outside Compass.
begin;
alter table public.customer_onboarding
  add column if not exists existing_customer boolean not null default false,
  alter column customer_email drop not null,
  alter column engineer_email drop not null,
  alter column target_date drop not null,
  alter column welcome drop not null,
  alter column jobs drop not null;

alter table public.customer_onboarding drop constraint if exists onboarding_record_shape;
alter table public.customer_onboarding add constraint onboarding_record_shape check (
  (existing_customer and contact_id is null and customer_email is null and engineer_email is null
    and target_date is null and welcome is null and jobs is null and cardinality(completed) = 0
    and welcome_status = 'pending' and checklist_status = 'pending')
  or (not existing_customer and customer_email is not null and engineer_email is not null
    and target_date is not null and welcome is not null and jobs is not null)
);
grant insert (existing_customer), delete on public.customer_onboarding to authenticated;

drop policy if exists "Record an existing customer's completion" on public.customer_onboarding;
create policy "Record an existing customer's completion" on public.customer_onboarding
  for insert to authenticated with check (
    existing_customer and exists (
      select 1 from public.companies c where c.id = customer_onboarding.company_id
        and (c.relationship_status in ('customer','won') or c.tags @> array['#customer']::text[])
    )
  );

-- Undo can only clear a manual marker. A real checklist can never be removed here.
drop policy if exists "Undo manual onboarding completion" on public.customer_onboarding;
create policy "Undo manual onboarding completion" on public.customer_onboarding
  for delete to authenticated using (
    existing_customer and exists (select 1 from public.companies c where c.id = customer_onboarding.company_id)
  );
notify pgrst, 'reload schema';
commit;
