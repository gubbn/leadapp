-- Run against a disposable database with the Compass contact sync migration.
begin;
do $$
declare
  company uuid := gen_random_uuid();
  other_company uuid := gen_random_uuid();
  person uuid := gen_random_uuid();
  other_person uuid := gen_random_uuid();
  sent timestamptz := '2025-06-30 23:15:00+00';
  recipient text := encode(sha256(convert_to('person@example.invalid', 'UTF8')), 'hex');
  receipt jsonb;
begin
  if has_function_privilege('anon','public.record_team_contact(uuid,uuid,text,text,timestamptz,text)','execute')
      or not has_function_privilege('authenticated','public.record_team_contact(uuid,uuid,text,text,timestamptz,text)','execute') then
    raise exception 'Wrong sync permissions';
  end if;
  insert into public.companies(id, company_name, last_contact_date) values
    (company, 'Example Ltd', '2025-07-02'), (other_company, 'Other Ltd', null);
  insert into public.contacts(id, company_id, first_name, email, is_active) values
    (person, company, 'Sam', 'Person@example.invalid', false),
    (other_person, company, 'Jill', 'jill@example.invalid', true);
  receipt := public.record_team_contact(company, person, 'Ben', 'email_sent', sent, recipient);
  if receipt <> '{"logged":true,"contact_date":"2025-07-01","company_date":"2025-07-02","ben_date":"2025-07-01","maya_date":null}'::jsonb
    then raise exception 'Wrong date at UK midnight or newer company date lost'; end if;
  receipt := public.record_team_contact(company, person, 'Ben', 'email_sent', sent);
  if (receipt->>'logged')::boolean then raise exception 'Duplicate activity'; end if;
  perform public.record_team_contact(company, person, 'Maya', 'meeting_held', sent + interval '3 days');
  perform public.record_team_contact(company, person, 'Ben', 'call_completed', sent - interval '1 day');
  perform public.record_team_contact(company, person, 'Ben', 'call_completed', sent);
  if (select people from public.team_contact_counts('2025-07-01') where agent='Ben') is distinct from 1::bigint
    or (select people from public.team_contact_counts('2025-07-01') where agent='Maya') is distinct from 1::bigint
    or (select people from public.team_contact_counts('2025-06-01') where agent='Ben') is distinct from 1::bigint
    then raise exception 'Wrong number of people reached this month'; end if;
  if not exists (select from public.companies where id=company and last_contact_date='2025-07-04'
      and maya_last_contact_date='2025-07-04' and ben_last_contact_date='2025-07-01')
    or not exists (select from public.contacts where id=person and last_contact_date='2025-07-04'
      and maya_last_contact_date='2025-07-04' and ben_last_contact_date='2025-07-01' and is_active=false)
    then raise exception 'Dates regressed or unrelated fields changed'; end if;
  begin
    perform public.record_team_contact(other_company, person, 'Ben', 'email_sent', sent);
    raise exception 'Mismatched company accepted';
  exception when no_data_found then null; end;
  begin
    perform public.record_team_contact(company, other_person, 'Ben', 'email_sent', sent, recipient);
    raise exception 'Wrong recipient accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.record_team_contact(company, person, 'Maya', 'newsletter_approved', sent);
    raise exception 'Approval counted as contact';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.record_team_contact(company, person, 'Ben', 'meeting_held', now() + interval '1 day');
    raise exception 'Future meeting accepted';
  exception when invalid_parameter_value then null; end;
  if exists(select from public.contacts where id=other_person and last_contact_date is not null)
    or exists(select from public.companies where id=other_company and last_contact_date is not null)
    or (select count(*) from public.crm_activities where company_id=company) <> 4
    then raise exception 'Incorrect recipients or activity count'; end if;
end
$$;
rollback;
