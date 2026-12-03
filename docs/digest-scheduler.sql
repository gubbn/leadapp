-- Set compass_digest_endpoint and compass_cron_secret in Supabase Vault first.
begin;

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

do $$
begin
  if not exists (
    select 1 from vault.decrypted_secrets
    where name = 'compass_digest_endpoint' and decrypted_secret ~ '^https://[^/]+/api/customer-digest/check$'
  ) or not exists (
    select 1 from vault.decrypted_secrets
    where name = 'compass_cron_secret' and nullif(btrim(decrypted_secret), '') is not null
  ) then
    raise exception 'Add the Compass digest endpoint and cron secret in Vault first';
  end if;
end;
$$;

select cron.schedule('compass-digest', '*/5 * * * *', $job$
  select net.http_get(
    url := endpoint.decrypted_secret,
    headers := jsonb_build_object('Authorization', 'Bearer ' || btrim(secret.decrypted_secret)),
    timeout_milliseconds := 60000
  )
  from vault.decrypted_secrets endpoint
  cross join vault.decrypted_secrets secret
  where endpoint.name = 'compass_digest_endpoint' and secret.name = 'compass_cron_secret';
$job$);

commit;
