-- Disposable PostgreSQL fixture with the team contact and Ben outreach migrations.
begin;
do $$
declare
  business uuid := gen_random_uuid();
  sam uuid := gen_random_uuid();
  jill uuid := gen_random_uuid();
  lee uuid := gen_random_uuid();
  start_uk timestamptz := '2025-06-30 23:00:00+00';
  result record;
begin
  if has_function_privilege('anon','public.ben_outreach_counts(date,date)','execute')
    or not has_function_privilege('authenticated','public.ben_outreach_counts(date,date)','execute')
    then raise exception 'Unexpected reporting permissions'; end if;

  insert into public.companies(id,company_name) values (business,'Example Ltd');
  insert into public.contacts(id,company_id,first_name,is_active) values
    (sam,business,'Sam',false),(jill,business,'Jill',true),(lee,business,'Lee',true);

  -- The first action is entered late, before the selected month.
  perform public.record_team_contact(business,sam,'Ben','email_sent',start_uk);
  perform public.record_team_contact(business,sam,'Ben','email_sent',start_uk);
  perform public.record_team_contact(business,sam,'Ben','meeting_held',start_uk + interval '3 days');
  perform public.record_team_contact(business,sam,'Ben','call_completed',start_uk - interval '1 second');

  -- A previous Maya record cannot make Ben's introduction a follow-up.
  perform public.record_team_contact(business,jill,'Maya','email_sent',start_uk - interval '1 day');
  perform public.record_team_contact(business,jill,'Ben','email_sent',start_uk);
  perform public.record_team_contact(business,jill,'Ben','call_completed',start_uk);
  perform public.record_team_contact(business,lee,'Ben','meeting_held',start_uk + interval '30 days');
  perform public.record_team_contact(business,lee,'Ben','call_completed',start_uk + interval '31 days');

  insert into public.crm_activities(company_id,contact_id,activity_type,contact_agent,summary,occurred_at)
    values (business,lee,'note','Ben','Research',start_uk),
           (business,jill,'call',null,'Staff call',start_uk),
           (business,null,'email','Ben','No linked person',start_uk),
           (business,sam,'email','Maya','Historic activity',start_uk),
           (business,lee,'meeting','Ben','Scheduled',now() + interval '1 day');

  select * into strict result from public.ben_outreach_counts('2025-07-01','2025-07-01');
  if result.month_key <> '2025-07' or result.first_contacts <> 2 or result.follow_ups <> 3
    then raise exception 'July should have two first contacts and three follow-ups'; end if;
  if (select first_contacts from public.ben_outreach_counts('2025-06-01','2025-06-01')) is distinct from 1::bigint
    or (select follow_ups from public.ben_outreach_counts('2025-08-01','2025-08-01')) is distinct from 1::bigint
    then raise exception 'Wrong UK month boundaries'; end if;
  select sum(first_contacts) as firsts, sum(follow_ups) as repeats into result
    from public.ben_outreach_counts('2025-06-01',current_date + 2);
  if result.firsts <> 3 or result.repeats <> 4 then raise exception 'Incorrect history totals'; end if;
end
$$;
rollback;
