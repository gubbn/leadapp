-- One contact-day per person, agent and channel, including retries from HQ.
-- The caller must already be able to read and update both linked CRM records.
begin;
set local lock_timeout = '3s';

alter table public.companies
  add column if not exists ben_last_contact_date date,
  add column if not exists maya_last_contact_date date;
alter table public.contacts
  add column if not exists ben_last_contact_date date,
  add column if not exists maya_last_contact_date date;
alter table public.crm_activities
  add column if not exists contact_agent text check (contact_agent in ('Ben', 'Maya'));

create unique index if not exists crm_team_contact_day
  on public.crm_activities (company_id, contact_id, contact_agent, activity_type,
    ((occurred_at at time zone 'Europe/London')::date))
  where contact_agent is not null;

create or replace function public.record_team_contact(
  p_company_id uuid, p_contact_id uuid, p_agent text, p_event text,
  p_occurred_at timestamptz, p_recipient_hash text default null
) returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  contact_day date := (p_occurred_at at time zone 'Europe/London')::date;
  channel text := case p_event
    when 'email_sent' then 'email'
    when 'call_completed' then 'call'
    when 'meeting_held' then 'meeting'
  end;
  person public.contacts%rowtype;
  business public.companies%rowtype;
  logged boolean;
begin
  if p_agent is null or p_agent not in ('Ben', 'Maya') or channel is null
      or p_occurred_at is null or not isfinite(p_occurred_at) or p_occurred_at > now() then
    raise exception 'A confirmed contact and a valid past time are required.' using errcode = '22023';
  end if;

  select * into strict business from public.companies where id = p_company_id for update;
  select * into strict person from public.contacts
    where id = p_contact_id and company_id = p_company_id for update;
  -- The HQ mail worker also checks that the address still belongs to this recipient.
  if p_recipient_hash is not null and (
    channel <> 'email' or nullif(trim(person.email), '') is null or
    encode(sha256(convert_to(lower(trim(person.email)), 'UTF8')), 'hex') <> p_recipient_hash
  ) then
    raise exception 'The recipient no longer matches this contact.' using errcode = '22023';
  end if;

  insert into public.crm_activities(company_id, contact_id, contact_agent, activity_type, occurred_at, summary)
  values (p_company_id, p_contact_id, p_agent, channel, p_occurred_at,
    p_agent || ' · ' || replace(p_event, '_', ' ') || ' · ' ||
      coalesce(nullif(trim(concat_ws(' ', person.first_name, person.last_name)), ''), 'Linked contact'))
  on conflict do nothing;
  logged := found;

  if person.last_contact_date is null or person.last_contact_date < contact_day
     or coalesce(case when p_agent = 'Ben' then person.ben_last_contact_date else person.maya_last_contact_date end, '-infinity') < contact_day then
    update public.contacts set
      last_contact_date = greatest(last_contact_date, contact_day),
      ben_last_contact_date = case when p_agent = 'Ben' then greatest(ben_last_contact_date, contact_day) else ben_last_contact_date end,
      maya_last_contact_date = case when p_agent = 'Maya' then greatest(maya_last_contact_date, contact_day) else maya_last_contact_date end,
      updated_at = now()
    where id = p_contact_id and company_id = p_company_id
    returning * into strict person;
  end if;

  if business.last_contact_date is null or business.last_contact_date < contact_day
     or coalesce(case when p_agent = 'Ben' then business.ben_last_contact_date else business.maya_last_contact_date end, '-infinity') < contact_day then
    update public.companies set
      last_contact_date = greatest(last_contact_date, contact_day),
      ben_last_contact_date = case when p_agent = 'Ben' then greatest(ben_last_contact_date, contact_day) else ben_last_contact_date end,
      maya_last_contact_date = case when p_agent = 'Maya' then greatest(maya_last_contact_date, contact_day) else maya_last_contact_date end,
      updated_at = now()
    where id = p_company_id
    returning * into strict business;
  end if;

  return jsonb_build_object('logged', logged, 'contact_date', person.last_contact_date,
    'company_date', business.last_contact_date, 'ben_date', person.ben_last_contact_date,
    'maya_date', person.maya_last_contact_date);
end
$$;

revoke all on function public.record_team_contact(uuid, uuid, text, text, timestamptz, text) from public, anon;
grant execute on function public.record_team_contact(uuid, uuid, text, text, timestamptz, text) to authenticated, service_role;

-- A person reached through several channels still counts once per agent this month.
create or replace function public.team_contact_counts(p_month date)
returns table (agent text, people bigint)
language sql stable security invoker set search_path = ''
as $$
  select contact_agent, count(distinct contact_id)
  from public.crm_activities
  where contact_agent is not null
    and occurred_at >= (date_trunc('month', p_month::timestamp) at time zone 'Europe/London')
    and occurred_at < ((date_trunc('month', p_month::timestamp) + interval '1 month') at time zone 'Europe/London')
  group by contact_agent
$$;

revoke all on function public.team_contact_counts(date) from public, anon;
grant execute on function public.team_contact_counts(date) to authenticated, service_role;
commit;
