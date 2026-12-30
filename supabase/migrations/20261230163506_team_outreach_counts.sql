-- Count confirmed activity for the requested UK calendar months. Keep all
-- earlier history in the window so changing plans never resets first contact.
begin;

create or replace function public.ben_outreach_counts(p_from date, p_through date)
returns table (
  month_key text,
  first_contacts bigint,
  follow_ups bigint
)
language sql stable security invoker set search_path = ''
as $$
  with history as (
    select occurred_at,
           row_number() over (
             partition by contact_id
             order by occurred_at, created_at, id
           ) as contact_number
    from public.crm_activities
    where contact_agent = 'Ben'
      and contact_id is not null
      and activity_type in ('email', 'call', 'meeting')
      and occurred_at <= now()
      and occurred_at < ((date_trunc('month', p_through::timestamp) + interval '1 month') at time zone 'Europe/London')
  )
  select to_char(occurred_at at time zone 'Europe/London', 'YYYY-MM'),
         count(*) filter (where contact_number = 1),
         count(*) filter (where contact_number > 1)
  from history
  where occurred_at >= (date_trunc('month', p_from::timestamp) at time zone 'Europe/London')
  group by 1
$$;

revoke all on function public.ben_outreach_counts(date, date) from public, anon;
grant execute on function public.ben_outreach_counts(date, date) to authenticated, service_role;

commit;
