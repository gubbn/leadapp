-- Apply after docs/quotes.sql.
begin;

alter table public.quotes add column if not exists won_on date;

create or replace function public.record_quote_win()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.status <> 'won' then
    new.won_on := null;
  elsif tg_op = 'INSERT' or old.status <> 'won' then
    new.won_on := coalesce(new.won_on, (now() at time zone 'Europe/London')::date);
  end if;
  return new;
end;
$$;

revoke execute on function public.record_quote_win() from public, anon, authenticated;
drop trigger if exists record_quote_win on public.quotes;
create trigger record_quote_win before insert or update of status, won_on on public.quotes
for each row execute function public.record_quote_win();

create or replace function public.won_quote_values()
returns table (overall numeric, this_month numeric, without_date bigint)
language sql stable security invoker set search_path = '' as $$
  with london as (select (now() at time zone 'Europe/London')::date as today),
    won as (
      select won_on, coalesce(one_off_value, 0) + coalesce(subscription_value, 0) as total_value
      from public.quotes
      where status = 'won'
    )
  select coalesce(sum(total_value), 0),
    coalesce(sum(total_value) filter (where won_on between date_trunc('month', today::timestamp)::date and today), 0),
    count(*) filter (where won_on is null)
  from won cross join london;
$$;

revoke all on function public.won_quote_values() from public, anon, authenticated;
grant execute on function public.won_quote_values() to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
