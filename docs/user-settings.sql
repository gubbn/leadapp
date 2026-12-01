-- Per-account preferences and daily, weekly, and test digest delivery claims.
begin;

create table if not exists public.compass_user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  theme text not null default 'light' check (theme in ('light', 'dark', 'system')),
  digest_cadence text not null default 'off' check (digest_cadence in ('off', 'daily', 'weekly'))
);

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
