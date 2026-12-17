-- Only enable this hook after a successful direct Microsoft login and
-- an independent password test of the selected emergency account.
-- If a token hook already exists, integrate these checks into it first.
begin;

create or replace function public.compass_emergency_access_token_hook(event jsonb)
returns jsonb
language plpgsql stable security invoker
set search_path = ''
as $$
declare
  emergency constant uuid := '<MASTER_USER_UUID>'::uuid;
  claims jsonb := event->'claims';
  methods jsonb := claims->'amr';
begin
  if (event->>'user_id')::uuid = emergency
     and claims->>'sub' = emergency::text
     and claims->>'role' = 'authenticated'
     and coalesce((claims->>'is_anonymous')::boolean, false) = false
     and event->>'authentication_method' in ('password', 'token_refresh', 'totp')
     and methods @> '[{"method":"password"}]'::jsonb
     and not exists (
       select from jsonb_array_elements(methods) m
       where coalesce(m->>'method', '') not in ('password', 'token_refresh', 'totp')
     ) then
    return jsonb_build_object('claims', claims);
  end if;
  return jsonb_build_object('error', jsonb_build_object(
    'http_code', 403, 'message', 'Sign in to Compass with Microsoft 365.'
  ));
end;
$$;

revoke execute on function public.compass_emergency_access_token_hook(jsonb)
  from public, anon, authenticated;
grant usage on schema public to supabase_auth_admin;
grant execute on function public.compass_emergency_access_token_hook(jsonb)
  to supabase_auth_admin;

commit;
