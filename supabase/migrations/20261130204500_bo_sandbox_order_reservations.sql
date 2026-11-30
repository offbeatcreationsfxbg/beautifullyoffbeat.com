create table public.bo_sandbox_orders (
  id uuid primary key,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 minutes',
  status text not null default 'reserved' check (status in ('reserved', 'paid', 'canceled')),
  cart jsonb not null,
  items jsonb not null,
  shipping_address jsonb not null,
  shipping_service text not null check (shipping_service in ('USPS Ground Advantage', 'USPS Priority Mail')),
  shipping_cents integer not null check (shipping_cents > 0),
  subtotal_cents bigint not null check (subtotal_cents > 0),
  tax_cents bigint not null check (tax_cents >= 0),
  tax_basis_points integer not null check (tax_basis_points >= 0),
  total_cents bigint generated always as (subtotal_cents + shipping_cents + tax_cents) stored,
  square_link_id text unique,
  square_order_id text unique,
  square_payment_id text unique,
  paid_at timestamptz,
  tracking_number text,
  check ((square_link_id is null) = (square_order_id is null)),
  check ((status = 'paid') = (square_payment_id is not null and paid_at is not null))
);

create index bo_sandbox_orders_reserved_expiry on public.bo_sandbox_orders(expires_at) where status = 'reserved';
alter table public.bo_sandbox_orders enable row level security;
revoke all on public.bo_sandbox_orders from public, anon, authenticated;
grant select, update (tracking_number) on public.bo_sandbox_orders to authenticated;
grant select, insert, update, delete on public.bo_sandbox_orders to service_role;

create policy bo_sandbox_paid_order_read on public.bo_sandbox_orders
for select to authenticated using (status = 'paid' and exists (
  select 1 from public.bo_admin_users where user_id = (select auth.uid())
));

create policy bo_sandbox_paid_order_tracking on public.bo_sandbox_orders
for update to authenticated using (status = 'paid' and exists (
  select 1 from public.bo_admin_users where user_id = (select auth.uid())
)) with check (status = 'paid' and exists (
  select 1 from public.bo_admin_users where user_id = (select auth.uid())
));

create function public.bo_reserve_sandbox_order(
  p_id uuid, p_cart jsonb, p_address jsonb, p_service text, p_shipping_cents integer
)
returns public.bo_sandbox_orders language plpgsql set search_path = '' as $$
declare
  existing public.bo_sandbox_orders;
  totals jsonb;
  snapshot jsonb;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('bo_checkout_' || p_id::text, 0));
  select * into existing from public.bo_sandbox_orders where id = p_id for update;
  if found then
    if (existing.cart, existing.shipping_address, existing.shipping_service, existing.shipping_cents)
        is distinct from (p_cart, p_address, p_service, p_shipping_cents) then
      raise exception 'Checkout attempt already exists with different details' using errcode = '22023';
    end if;
    return existing;
  end if;

  -- Validate cart syntax before taking product locks, then price it again under lock.
  perform public.bo_sandbox_merchandise_totals(p_cart, p_address->>'state');
  perform product.id from public.bo_products as product
    join jsonb_object_keys(p_cart) as item(id) on product.id = item.id::uuid
    order by product.id for update of product;
  totals := public.bo_sandbox_merchandise_totals(p_cart, p_address->>'state');

  select jsonb_agg(jsonb_build_object(
    'id', product.id, 'name', product.name,
    'unitCents', round(product.price * 100)::bigint, 'quantity', item.quantity::text::integer
  ) order by product.id) into snapshot
  from public.bo_products as product
  join jsonb_each(p_cart) as item(id, quantity) on product.id = item.id::uuid;

  insert into public.bo_sandbox_orders (
    id, cart, items, shipping_address, shipping_service, shipping_cents,
    subtotal_cents, tax_cents, tax_basis_points
  ) values (
    p_id, p_cart, snapshot, p_address, p_service, p_shipping_cents,
    (totals->>'subtotalCents')::bigint, (totals->>'taxCents')::bigint, (totals->>'taxBasisPoints')::integer
  ) returning * into existing;

  update public.bo_products as product set stock = product.stock - item.quantity::text::integer
  from jsonb_each(p_cart) as item(id, quantity) where product.id = item.id::uuid;
  return existing;
end;
$$;

-- Call only after Square confirms the checkout order is canceled.
create function public.bo_cancel_sandbox_order(p_id uuid, p_square_order_id text)
returns boolean language plpgsql set search_path = '' as $$
declare
  canceled_cart jsonb;
begin
  if p_square_order_id is null then return false; end if;
  update public.bo_sandbox_orders set status = 'canceled'
  where id = p_id and status = 'reserved' and square_order_id = p_square_order_id
  returning cart into canceled_cart;
  if not found then return false; end if;
  perform product.id from public.bo_products as product
    join jsonb_object_keys(canceled_cart) as item(id) on product.id = item.id::uuid
    order by product.id for update of product;
  update public.bo_products as product set stock = product.stock + item.quantity::text::integer
  from jsonb_each(canceled_cart) as item(id, quantity) where product.id = item.id::uuid;
  return true;
end;
$$;

-- Call only with a completed payment independently retrieved from Square.
create function public.bo_confirm_sandbox_order(p_square_order_id text, p_payment_id text, p_total_cents bigint)
returns boolean language plpgsql set search_path = '' as $$
begin
  update public.bo_sandbox_orders set status = 'paid', square_payment_id = p_payment_id, paid_at = now()
  where square_order_id = p_square_order_id and status = 'reserved'
    and total_cents = p_total_cents and length(p_payment_id) > 0;
  if found then return true; end if;
  return exists (
    select 1 from public.bo_sandbox_orders
    where square_order_id = p_square_order_id and square_payment_id = p_payment_id
      and total_cents = p_total_cents and status = 'paid'
  );
end;
$$;

revoke all on function public.bo_reserve_sandbox_order(uuid, jsonb, jsonb, text, integer),
  public.bo_cancel_sandbox_order(uuid, text),
  public.bo_confirm_sandbox_order(text, text, bigint) from public, anon, authenticated;
grant execute on function public.bo_reserve_sandbox_order(uuid, jsonb, jsonb, text, integer),
  public.bo_cancel_sandbox_order(uuid, text),
  public.bo_confirm_sandbox_order(text, text, bigint) to service_role;
