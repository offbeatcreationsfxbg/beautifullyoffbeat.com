alter table public.bo_shipping_boxes
  add column outside_length_in numeric check (outside_length_in >= length_in),
  add column outside_width_in numeric check (outside_width_in >= width_in),
  add column outside_height_in numeric check (outside_height_in >= height_in);

create table public.bo_shipping_quote_cache (
  quote_key text primary key,
  expires_at timestamptz not null,
  rates jsonb
);
create table public.bo_shipping_quote_budget (
  bucket text primary key,
  expires_at timestamptz not null,
  requests integer not null
);
alter table public.bo_shipping_quote_cache enable row level security;
alter table public.bo_shipping_quote_budget enable row level security;
revoke all on public.bo_shipping_quote_cache, public.bo_shipping_quote_budget from public, anon, authenticated;
grant select, insert, update, delete on public.bo_shipping_quote_cache, public.bo_shipping_quote_budget to service_role;

create function public.bo_claim_shipping_quote(p_key text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  cached public.bo_shipping_quote_cache%rowtype;
  hits integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('bo_shippo_sandbox_budget', 0));
  delete from public.bo_shipping_quote_cache where expires_at <= now();
  select * into cached from public.bo_shipping_quote_cache where quote_key = p_key;
  if found then
    return jsonb_build_object('status', case when cached.rates is null then 'pending' else 'cached' end, 'rates', cached.rates);
  end if;
  insert into public.bo_shipping_quote_budget as b values ('sandbox', now() + interval '1 hour', 1)
  on conflict (bucket) do update set
    requests = case when b.expires_at <= now() then 1 else b.requests + 1 end,
    expires_at = case when b.expires_at <= now() then now() + interval '1 hour' else b.expires_at end
  returning requests into hits;
  if hits > 60 then return '{"status":"limited"}'::jsonb; end if;
  insert into public.bo_shipping_quote_cache values (p_key, now() + interval '30 seconds', null);
  return '{"status":"claimed"}'::jsonb;
end;
$$;
revoke all on function public.bo_claim_shipping_quote(text) from public, anon, authenticated;
grant execute on function public.bo_claim_shipping_quote(text) to service_role;
