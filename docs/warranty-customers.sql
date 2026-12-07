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

create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;

create or replace function public.warranty_company_match_name(company_name text)
returns text
language sql immutable strict set search_path = ''
as $$
  select regexp_replace(
    btrim(regexp_replace(lower(company_name), '[^[:alnum:]]+', ' ', 'g')),
    ' (limited|ltd|plc|llp|inc|llc|corporation|corp)$', ''
  );
$$;

create or replace function public.save_named_ad_hoc_warranty(
  p_source_key text,
  p_warranty jsonb,
  p_company_id uuid default null,
  p_reviewed_company_ids uuid[] default null
)
returns jsonb
language plpgsql security invoker set search_path = pg_catalog, extensions, public
as $$
declare
  v_warranty public.warranties%rowtype := jsonb_populate_record(null::public.warranties, p_warranty);
  v_company_name text := btrim(regexp_replace(v_warranty.customer_name, '[[:space:]]+', ' ', 'g'));
  v_input_name text := lower(v_company_name);
  v_match_name text := public.warranty_company_match_name(v_company_name);
  v_company_id uuid := p_company_id;
  v_candidates jsonb;
  v_candidate_ids uuid[];
  v_has_exact boolean;
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in to save a warranty.' using errcode = '42501';
  end if;
  if coalesce(p_source_key, '') !~ '^manual:[0-9a-f-]{36}$'
    or coalesce(char_length(v_company_name), 0) not between 1 and 200 then
    raise exception 'A company name is required to save this warranty.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_source_key, 0));
  if exists (select 1 from public.warranties where source_key = p_source_key) then
    return jsonb_build_object('status', 'saved');
  end if;

  if v_company_id is null then
    -- Recheck matches under the same lock for all new companies created from warranties.
    perform pg_advisory_xact_lock(hashtextextended('warranty-company-creation', 0));

    with names as (
      select id, company_name, location, domain,
        lower(btrim(regexp_replace(company_name, '[[:space:]]+', ' ', 'g'))) = v_input_name as exact,
        public.warranty_company_match_name(company_name) as match_name
      from public.companies
      where company_name is not null
    ), scored as (
      select id, company_name, location, domain, exact,
        greatest(
          similarity(match_name, v_match_name),
          similarity(replace(match_name, ' ', ''), replace(v_match_name, ' ', '')),
          case when least(char_length(match_name), char_length(v_match_name)) >= 4 then
            0.65 * greatest(strict_word_similarity(match_name, v_match_name), strict_word_similarity(v_match_name, match_name))
          else 0 end
        ) as score
      from names
    ), candidates as (
      select id, company_name, location, domain, exact, score
      from scored
      where exact or score >= 0.42
      order by exact desc, score desc, company_name, id
      limit 8
    )
    select jsonb_agg(to_jsonb(candidates) - 'score' order by exact desc, score desc, company_name, id),
      array_agg(id order by exact desc, score desc, company_name, id), bool_or(exact)
    into v_candidates, v_candidate_ids, v_has_exact
    from candidates;

    if v_candidate_ids is not null and (v_has_exact or v_candidate_ids is distinct from p_reviewed_company_ids) then
      return jsonb_build_object('status', 'review', 'companies', v_candidates);
    end if;

    insert into public.companies (company_name, size_band, relationship_status)
    values (v_company_name, 'unknown', 'customer')
    returning id into v_company_id;
  else
    select company_name into v_company_name from public.companies where id = v_company_id;
    if not found then
      raise exception 'The selected company is no longer available. Check the company name again.';
    end if;
  end if;

  insert into public.warranties (
    source_key, company_id, is_ad_hoc, customer_name, product_name, warranty_type,
    serial_number, expiry_date, owner_name, owner_email, notes
  ) values (
    p_source_key, v_company_id, true, v_company_name, v_warranty.product_name, v_warranty.warranty_type,
    v_warranty.serial_number, v_warranty.expiry_date, v_warranty.owner_name, v_warranty.owner_email, v_warranty.notes
  );
  return jsonb_build_object('status', 'saved');
end;
$$;

revoke all on function public.warranty_company_match_name(text) from public, anon;
revoke all on function public.save_named_ad_hoc_warranty(text, jsonb, uuid, uuid[]) from public, anon;
grant execute on function public.warranty_company_match_name(text) to authenticated;
grant execute on function public.save_named_ad_hoc_warranty(text, jsonb, uuid, uuid[]) to authenticated;

notify pgrst, 'reload schema';
commit;
