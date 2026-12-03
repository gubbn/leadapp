-- Per-account preferences and daily, weekly, and test digest delivery claims.
begin;

create table if not exists public.compass_user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  theme text not null default 'light' check (theme in ('light', 'dark', 'system')),
  digest_cadence text not null default 'off' check (digest_cadence in ('off', 'daily', 'weekly'))
);

alter table public.compass_user_settings
  add column if not exists daily_digest_time time(0) check (daily_digest_time < time '24:00' and extract(second from daily_digest_time) = 0),
  add column if not exists weekly_digest_time time(0) check (weekly_digest_time < time '24:00' and extract(second from weekly_digest_time) = 0);

update public.compass_user_settings
set daily_digest_time = case when digest_cadence = 'daily' then time '09:00' end,
    weekly_digest_time = case when digest_cadence = 'weekly' then time '09:00' end
where daily_digest_time is null and weekly_digest_time is null and digest_cadence in ('daily', 'weekly');

alter table public.compass_user_settings enable row level security;
revoke all on table public.compass_user_settings from public, anon, authenticated;
grant select on table public.compass_user_settings to authenticated;
grant select, insert, update on table public.compass_user_settings to service_role;

drop policy if exists "Read own Compass settings" on public.compass_user_settings;
create policy "Read own Compass settings" on public.compass_user_settings
  for select to authenticated using ((select auth.uid()) = user_id);

create table if not exists public.compass_digest_deliveries (
  delivery_key text not null,
  recipient text not null,
  status text not null default 'claimed' check (status in ('claimed', 'accepted', 'failed')),
  attempted_at timestamptz not null default now(),
  primary key (delivery_key, recipient)
);

alter table public.compass_digest_deliveries enable row level security;
revoke all on table public.compass_digest_deliveries from public, anon, authenticated;
grant select, insert, update on table public.compass_digest_deliveries to service_role;

notify pgrst, 'reload schema';
commit;
