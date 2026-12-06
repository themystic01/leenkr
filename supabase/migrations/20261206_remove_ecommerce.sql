-- Remove the product commerce that was built on top of the showcase.
--
-- Products stay as cards that carry a price and a link to wherever the product
-- lives, so the catalogue, the plan caps and the admin console all keep working
-- without checkout, orders, payouts or private file delivery.

begin;

/* ------------------------- 1. commerce functions ------------------------- */

drop function if exists public.order_start(uuid, text, text);
drop function if exists public.order_fulfill(text, numeric, text);
drop function if exists public.order_receipt(text);
drop function if exists public.purchase_product(uuid, text, text);
drop function if exists public.purchase_product(uuid, text, text, text);
drop function if exists public.request_payout(uuid, numeric, text);
drop function if exists public.admin_orders(text, int, int);
drop function if exists public.admin_payouts(text, int, int);
drop function if exists public.admin_set_payout(uuid, text, text, text);

/* ---------------------------- 2. admin reads ----------------------------- */

-- Same counts as before, minus every money figure: no orders, no fees, no
-- payouts. Products and verified pages take their place.
create or replace function public.admin_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;

  return jsonb_build_object(
    'creators', (select count(*) from auth.users),
    'pages', (select count(*) from public.pages),
    'live', (select count(*) from public.pages where published and suspended_at is null),
    'draft', (select count(*) from public.pages where not published and suspended_at is null),
    'suspended', (select count(*) from public.pages where suspended_at is not null),
    'verified', (select count(*) from public.pages where verified and suspended_at is null),
    'products', (select count(*) from public.page_products)
  );
end
$$;

create or replace function public.admin_pages(
  p_search text default null,
  p_state text default 'all',
  p_limit int default 20,
  p_offset int default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_limit int := least(greatest(coalesce(p_limit, 20), 1), 100);
  v_offset int := greatest(coalesce(p_offset, 0), 0);
  v_total int;
  v_rows jsonb;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;

  with base as (
    select
      p.id,
      p.username,
      p.name,
      p.owner_id as "ownerId",
      u.email as "ownerEmail",
      p.published,
      p.verified,
      p.suspended_at as "suspendedAt",
      p.suspended_reason as "suspendedReason",
      p.created_at as "createdAt",
      (select count(*) from public.page_products pp where pp.page_id = p.id) as products
    from public.pages p
    left join auth.users u on u.id = p.owner_id
  ), filtered as (
    select * from base b
    where (
      coalesce(trim(p_search), '') = ''
      or b.username ilike '%' || trim(p_search) || '%'
      or coalesce(b.name, '') ilike '%' || trim(p_search) || '%'
      or coalesce(b."ownerEmail", '') ilike '%' || trim(p_search) || '%'
    )
    and (
      coalesce(p_state, 'all') = 'all'
      or (p_state = 'live' and b.published and b."suspendedAt" is null)
      or (p_state = 'draft' and not b.published and b."suspendedAt" is null)
      or (p_state = 'suspended' and b."suspendedAt" is not null)
      or (p_state = 'unverified' and not b.verified)
    )
  )
  select count(*) into v_total from filtered;

  with base as (
    select
      p.id,
      p.username,
      p.name,
      p.owner_id as "ownerId",
      u.email as "ownerEmail",
      p.published,
      p.verified,
      p.suspended_at as "suspendedAt",
      p.suspended_reason as "suspendedReason",
      p.created_at as "createdAt",
      (select count(*) from public.page_products pp where pp.page_id = p.id) as products
    from public.pages p
    left join auth.users u on u.id = p.owner_id
  ), filtered as (
    select * from base b
    where (
      coalesce(trim(p_search), '') = ''
      or b.username ilike '%' || trim(p_search) || '%'
      or coalesce(b.name, '') ilike '%' || trim(p_search) || '%'
      or coalesce(b."ownerEmail", '') ilike '%' || trim(p_search) || '%'
    )
    and (
      coalesce(p_state, 'all') = 'all'
      or (p_state = 'live' and b.published and b."suspendedAt" is null)
      or (p_state = 'draft' and not b.published and b."suspendedAt" is null)
      or (p_state = 'suspended' and b."suspendedAt" is not null)
      or (p_state = 'unverified' and not b.verified)
    )
  )
  select coalesce(jsonb_agg(to_jsonb(f) order by f."createdAt" desc), '[]'::jsonb)
    into v_rows
    from (
      select * from filtered
      order by "createdAt" desc
      limit v_limit offset v_offset
    ) f;

  return jsonb_build_object('total', v_total, 'rows', v_rows);
end
$$;

revoke all on function public.admin_stats() from public, anon;
revoke all on function public.admin_pages(text, text, int, int) from public, anon;
grant execute on function public.admin_stats() to authenticated;
grant execute on function public.admin_pages(text, text, int, int) to authenticated;

/* ------------------------- 3. commerce tables ---------------------------- */

-- Test data only: a couple of simulated orders and one test file row.
drop table if exists public.page_orders;
drop table if exists public.product_files;
drop table if exists public.payouts;
drop table if exists public.payout_accounts;

commit;
