-- Apply after company-tags.sql, warranty-customers.sql and maintenance-visits.sql.
-- Re-run after installing optional CRM modules with new company links.
begin;
set local lock_timeout = '4s';

-- Only Compass-signed Microsoft sessions carry these top-level claims.
create or replace function public.can_manage_internal_companies()
returns boolean language sql stable security invoker set search_path = ''
as $$
  select auth.uid() is not null and coalesce(auth.jwt() @>
    '{"iss":"compass","compass_access":"entra","compass_admin":true}'::jsonb, false);
$$;
revoke all on function public.can_manage_internal_companies() from public, anon;
grant execute on function public.can_manage_internal_companies() to authenticated;

-- Match the tag editor's normalisation, including legacy case and missing #.
create or replace function public.is_internal_company(tags text[])
returns boolean language sql immutable security invoker set search_path = ''
as $$
  select exists (
    select from unnest(tags) t(tag)
    where btrim(regexp_replace(lower(tag), '[^a-z0-9_-]+', '-', 'g'), '-') = 'internal-company'
  );
$$;
revoke all on function public.is_internal_company(text[]) from public, anon;
grant execute on function public.is_internal_company(text[]) to authenticated, service_role;

-- Older imported warranties store only a customer name. Matching needs to
-- see hidden companies, but must never expose their names to the Data API.
create schema if not exists compass_private;
revoke all on schema compass_private from public, anon, authenticated;
create or replace function compass_private.hidden_warranty_customer(customer_name text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null and exists (
    select from public.companies c
    where lower(btrim(c.company_name)) = lower(btrim(customer_name))
      and public.is_internal_company(c.tags)
  );
$$;
revoke all on function compass_private.hidden_warranty_customer(text) from public, anon;
grant execute on function compass_private.hidden_warranty_customer(text) to authenticated;

-- Restrictive policies intersect existing staff policies. Never grant new
-- table privileges. Preserve staff access on older tables that had RLS off.
do $$
declare
  item record;
  predicate text;
begin
  for item in
    select c.relname, c.relrowsecurity,
      string_agg(format('(%1$I is null or %1$I in (select id from public.%2$I))',
        a.attname, link.parent_table), ' and ' order by a.attname)
        filter (where link.column_name is not null) as links
    from pg_class c
    left join pg_attribute a on a.attrelid = c.oid and not a.attisdropped
    left join (values
      ('company_id', 'companies'), ('contact_id', 'contacts'), ('primary_contact_id', 'contacts'),
      ('deal_id', 'deals'), ('campaign_company_id', 'campaign_companies'), ('quote_id', 'quotes')
    ) link(column_name, parent_table) on link.column_name = a.attname
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
      and c.relname in (
        'companies', 'contacts', 'campaign_companies', 'campaign_targets', 'campaign_events', 'deals', 'crm_tasks',
        'crm_activities', 'quotes', 'quote_numbers', 'quote_nurture_attempts', 'customer_onboarding',
        'it_health_checks', 'proposals', 'offer_claims', 'networking_attendees', 'warranties',
        'maintenance_visits', 'maintenance_visit_history', 'lead_import_rows'
      )
      and (c.relname = 'companies' or link.column_name is not null)
    group by c.relname, c.relrowsecurity
  loop
    if not item.relrowsecurity then
      execute format('alter table public.%I enable row level security', item.relname);
      execute format('create policy "Existing staff access" on public.%I for all to authenticated
        using ((select auth.uid()) is not null) with check ((select auth.uid()) is not null)', item.relname);
    end if;
    if item.relname = 'companies' then
      predicate := '(select public.can_manage_internal_companies()) or not public.is_internal_company(tags)';
    elsif item.relname = 'warranties' then
      predicate := item.links || ' and (company_id is not null or (select public.can_manage_internal_companies())
        or not compass_private.hidden_warranty_customer(customer_name))';
    elsif item.relname = 'crm_activities' then
      -- Older change summaries included the literal tag, even after removal.
      predicate := item.links || ' and ((select public.can_manage_internal_companies())
        or position(''#internal-company'' in lower(summary)) = 0)';
    else
      predicate := item.links;
    end if;
    execute format('drop policy if exists "Respect company visibility" on public.%I', item.relname);
    execute format('create policy "Respect company visibility" on public.%I as restrictive for all
      using (%s) with check (%s)', item.relname, predicate, predicate);
  end loop;
end;
$$;

-- Owner-executed export and duplicate views would otherwise bypass the policies.
alter view if exists public.mail_merge_export set (security_invoker = true);
alter view if exists public.company_possible_duplicates set (security_invoker = true);

-- Internal purchases are independent of revenue. Removing the tag leaves
-- items private and stops their reminders until the company is internal again.
create table if not exists public.internal_company_items (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  kind text not null check (kind in ('Product', 'Service', 'Contract')),
  name text not null check (char_length(btrim(name)) between 1 and 200),
  supplier text check (char_length(supplier) <= 200),
  expiry_date date check (expiry_date between date '0001-01-01' and date '9999-12-31'),
  notes text check (char_length(notes) <= 2000)
);
create index if not exists internal_company_items_company_idx on public.internal_company_items(company_id, expiry_date, id);
create index if not exists internal_company_items_expiry_idx on public.internal_company_items(expiry_date, id)
  where expiry_date is not null;
alter table public.internal_company_items enable row level security;
revoke all on public.internal_company_items from public, anon, authenticated, service_role;
grant select, delete, insert (company_id, kind, name, supplier, expiry_date, notes),
  update (kind, name, supplier, expiry_date, notes) on public.internal_company_items to authenticated;
drop policy if exists "Manage items for internal companies" on public.internal_company_items;
create policy "Manage items for internal companies" on public.internal_company_items for all to authenticated
  using ((select public.can_manage_internal_companies()) and company_id in
    (select id from public.companies where public.is_internal_company(tags)))
  with check ((select public.can_manage_internal_companies()) and company_id in
    (select id from public.companies where public.is_internal_company(tags)));

-- Shared digests run under service_role, so apply the company rule explicitly.
create or replace function public.customer_digest_items(start_date date, end_date date)
returns jsonb language sql stable security invoker set search_path = ''
as $$
  select jsonb_build_object(
    'warranties', coalesce((
      select jsonb_agg(row_to_json(w) order by w.expiry_date, w.customer_name, w.product_name)
      from (
        select a.customer_name, a.product_name, a.expiry_date, a.action_status
        from public.warranties a left join public.companies c on c.id = a.company_id
        where a.expiry_date between start_date and end_date and not public.is_internal_company(c.tags)
          and (a.company_id is not null or not exists (
            select from public.companies i where lower(btrim(i.company_name)) = lower(btrim(a.customer_name))
              and public.is_internal_company(i.tags)
          ))
      ) w
    ), '[]'::jsonb),
    'visits', coalesce((
      select jsonb_agg(row_to_json(v) order by coalesce(v.planned_for, v.visit_date), v.company_name, v.company_id)
      from (
        select c.company_name, mv.company_id, mv.next_visit_date as visit_date, mv.frequency, mv.details, mv.planned, mv.planned_for
        from public.maintenance_visits mv join public.companies c on c.id = mv.company_id
        where coalesce(mv.planned_for, mv.next_visit_date) between start_date and end_date
          and (mv.frequency is not null or mv.last_visit_date is null) and not public.is_internal_company(c.tags)
      ) v
    ), '[]'::jsonb)
  );
$$;
revoke all on function public.customer_digest_items(date, date) from public, anon, authenticated;
grant execute on function public.customer_digest_items(date, date) to service_role;

notify pgrst, 'reload schema';
commit;
