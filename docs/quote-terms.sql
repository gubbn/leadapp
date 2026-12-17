-- Shared quote wording. Compass verifies the Microsoft administrator role on writes.
begin;

create table if not exists public.quote_terms (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 100),
  body text not null check (char_length(btrim(body)) between 1 and 50000),
  revision integer not null default 1 check (revision > 0),
  updated_by uuid not null,
  updated_at timestamptz not null default now()
);

create unique index if not exists quote_terms_name_idx on public.quote_terms (lower(btrim(name)));
alter table public.quote_terms enable row level security;
revoke all on table public.quote_terms from public, anon, authenticated, service_role;
grant select, insert, update on table public.quote_terms to service_role;

notify pgrst, 'reload schema';
commit;
