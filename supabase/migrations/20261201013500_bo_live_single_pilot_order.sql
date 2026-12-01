create unique index bo_live_single_pilot_order on public.bo_live_orders ((true)) where status in ('reserved', 'paid');
