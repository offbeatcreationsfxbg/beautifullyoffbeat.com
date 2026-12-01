select vault.create_secret(
  replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
  'bo_sandbox_cleanup_token',
  'Authorizes only the Beautifully Offbeat sandbox reservation sweep'
);

create function public.bo_verify_sandbox_cleanup_token(p_token text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from vault.decrypted_secrets
    where name = 'bo_sandbox_cleanup_token' and decrypted_secret = p_token
  );
$$;
revoke all on function public.bo_verify_sandbox_cleanup_token(text) from public, anon, authenticated;
grant execute on function public.bo_verify_sandbox_cleanup_token(text) to service_role;

select cron.schedule('bo-sandbox-reservation-cleanup', '*/5 * * * *', $job$
  select net.http_post(
    url := 'https://stkhsfxtmeeiepxnzgym.supabase.co/functions/v1/bo-sandbox-admin-checkout',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-BO-Cleanup-Token', (
        select decrypted_secret from vault.decrypted_secrets where name = 'bo_sandbox_cleanup_token'
      )
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
$job$);
