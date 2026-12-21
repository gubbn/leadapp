-- Apply after campaign-automation.sql. A staff member records the email reply.
-- Preferences survive campaign deletion and re-imports of the same address.
begin;
create table if not exists public.campaign_opt_outs (
  contact_id uuid not null,
  email text not null check (email = lower(btrim(email)) and email <> ''),
  campaign_id uuid,
  recorded_by uuid not null,
  created_at timestamptz not null default now(),
  primary key(contact_id,email)
);
create index if not exists campaign_opt_out_email on public.campaign_opt_outs(email);
alter table public.campaign_opt_outs enable row level security;
revoke all on public.campaign_opt_outs from public, anon, authenticated, service_role;
grant select,insert on public.campaign_opt_outs to service_role;

create or replace view public.campaign_recipient_preferences with (security_invoker=true) as
select c.id as contact_id, c.company_id, lower(btrim(c.email)) as email,
  (c.is_active and not coalesce(c.dnc,false) and not coalesce(co.dnc,false)) as contactable,
  exists (select 1 from public.campaign_opt_outs o
      where o.contact_id=c.id or o.email=lower(btrim(c.email))) as opted_out
from public.contacts c left join public.companies co on co.id=c.company_id;
revoke all on public.campaign_recipient_preferences from public, anon, authenticated;
grant select on public.campaign_recipient_preferences to service_role;

-- Reject a stale address and record the original campaign in the same transaction.
create or replace function public.record_campaign_opt_out(
  p_contact uuid, p_email text, p_actor uuid, p_campaign uuid default null
) returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  if p_email is null or btrim(p_email)='' or p_actor is null then return false; end if;
  perform 1 from public.contacts where id=p_contact and lower(btrim(email))=lower(btrim(p_email)) for share;
  if not found then return false; end if;
  if p_campaign is not null then
    update public.campaign_companies set unsubscribed_at=coalesce(unsubscribed_at,now())
      where campaign_id=p_campaign and contact_id=p_contact and
        (nullif(btrim(email_address_used),'') is null or lower(btrim(email_address_used))=lower(btrim(p_email)));
    if not found then return false; end if;
  end if;
  insert into public.campaign_opt_outs(contact_id,email,campaign_id,recorded_by)
    values (p_contact,lower(btrim(p_email)),p_campaign,p_actor)
    on conflict (contact_id,email) do nothing;
  return true;
end;
$$;
revoke all on function public.record_campaign_opt_out(uuid,text,uuid,uuid) from public, anon, authenticated;
grant execute on function public.record_campaign_opt_out(uuid,text,uuid,uuid) to service_role;
notify pgrst,'reload schema';
commit;
