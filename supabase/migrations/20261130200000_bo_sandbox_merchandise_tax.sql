-- Calculate the merchandise subtotal and tax for the Beautifully Offbeat sandbox.
-- Use a verified shipping destination before using this result to create a checkout.
-- Virginia sources in-state Internet sales to the location first taking the order.
-- Sandbox assumes the known Spotsylvania County business location.
-- Separately stated outbound postage is excluded from the merchandise subtotal.
create function public.bo_sandbox_merchandise_totals(p_cart jsonb, p_shipping_state text)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  cart_lines integer;
  available_lines integer;
  subtotal_cents bigint;
  tax_basis_points integer;
  tax_cents bigint;
begin
  if p_shipping_state is null or p_shipping_state not in (
    'AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL',
    'IN','IA','KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT',
    'NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC',
    'SD','TN','TX','UT','VT','VA','WA','WV','WI','WY'
  ) then
    raise exception 'A valid U.S. shipping state is required' using errcode = '22023';
  end if;

  if p_cart is null or jsonb_typeof(p_cart) <> 'object' then
    raise exception 'A cart object is required' using errcode = '22023';
  end if;

  select count(*) into cart_lines from jsonb_each(p_cart);
  if cart_lines < 1 or cart_lines > 25 or exists (
    select 1 from jsonb_each(p_cart) as item(product_id, quantity)
    where product_id !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
       or jsonb_typeof(quantity) <> 'number'
       or quantity::text !~ '^([1-9]|[1-4][0-9]|50)$'
  ) then
    raise exception 'Invalid cart items or quantities' using errcode = '22023';
  end if;

  if (select sum(quantity::text::integer) from jsonb_each(p_cart) as item(product_id, quantity)) > 50 then
    raise exception 'Cart exceeds 50 units' using errcode = '22023';
  end if;

  select count(*), sum(round(product.price * 100)::bigint * item.quantity::text::integer)
    into available_lines, subtotal_cents
  from jsonb_each(p_cart) as item(product_id, quantity)
  join public.bo_products as product on product.id = item.product_id::uuid
  where product.published is true and product.price > 0
    and product.stock >= item.quantity::text::integer;

  if available_lines <> cart_lines then
    raise exception 'Product or quantity unavailable' using errcode = '22023';
  end if;

  tax_basis_points := case when p_shipping_state = 'VA' then 530 else 0 end;
  tax_cents := round(subtotal_cents * tax_basis_points / 10000.0)::bigint;
  return jsonb_build_object(
    'subtotalCents', subtotal_cents,
    'taxBasisPoints', tax_basis_points,
    'taxCents', tax_cents
  );
end;
$$;

revoke all on function public.bo_sandbox_merchandise_totals(jsonb, text) from public, anon, authenticated;
grant execute on function public.bo_sandbox_merchandise_totals(jsonb, text) to service_role;
