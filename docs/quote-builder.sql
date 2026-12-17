-- Additional private working drafts. No rows are added to the quote register here.
begin;

create table if not exists public.quote_drafts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  content jsonb not null check (jsonb_typeof(content) = 'object'
    and jsonb_typeof(content -> 'lines') = 'array' and content ? 'lines'),
  updated_at timestamptz not null default now()
);

create index if not exists quote_drafts_owner_idx on public.quote_drafts(owner_id, updated_at desc);
alter table public.quote_drafts enable row level security;
revoke all on public.quote_drafts from public, anon, authenticated;
grant select, insert, update, delete on public.quote_drafts to authenticated;

drop policy if exists "Own quote drafts" on public.quote_drafts;
create policy "Own quote drafts" on public.quote_drafts for all to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

notify pgrst, 'reload schema';
commit;
