-- Gumroad memberships own the money; the subscriptions table owns the plan.
--
-- account_plan() already answers "what plan is this account on" from the live
-- row in public.subscriptions, so switching provider only changes how that row
-- is written: a Gumroad ping hits api/gumroad.js, which calls
-- apply_gumroad_sale() with the sale, and the function finds the account and
-- extends the period. Nothing in the client may declare a plan.
--
-- A product in Gumroad maps to a row in billing_plans through its product id.
-- Fill those ids once the four membership products exist; until then a ping is
-- stored and answered with unknown_product.

begin;

/* --------------------------- 1. the price list --------------------------- */

alter table public.billing_plans
  drop column if exists paystack_plan_code,
  add column if not exists gumroad_product_id text,
  add column if not exists gumroad_permalink text,
  add column if not exists amount_usd integer;

create unique index if not exists billing_plans_gumroad_product_idx
  on public.billing_plans (gumroad_product_id)
  where gumroad_product_id is not null;

update public.billing_plans
  set amount_usd = case code
    when 'pro_monthly' then 4
    when 'pro_yearly' then 48
    when 'creator_monthly' then 9
    when 'creator_yearly' then 108
  end
  where code in ('pro_monthly', 'pro_yearly', 'creator_monthly', 'creator_yearly');

/* -------------------------- 2. the subscriptions ------------------------- */

alter table public.subscriptions
  drop column if exists paystack_customer_code,
  drop column if exists paystack_subscription_code,
  drop column if exists paystack_email_token,
  drop column if exists authorization_code,
  add column if not exists provider text not null default 'gumroad',
  add column if not exists gumroad_sale_id text,
  add column if not exists gumroad_subscription_id text,
  add column if not exists buyer_email text,
  add column if not exists cancelled_at timestamptz,
  add constraint subscriptions_gumroad_subscription_key unique (gumroad_subscription_id);

-- Receipts stay in Gumroad; nothing read this table.
drop table if exists public.billing_charges;

/* ---------------------- 3. applying a Gumroad event ---------------------- */

-- Called only by api/gumroad.js with the service role key. Gumroad retries a
-- ping, so the event id is the primary key of billing_events and a repeat is a
-- no-op once the first delivery has been processed.
create or replace function public.apply_gumroad_sale(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_kind text := coalesce(nullif(payload->>'resource_name', ''), 'sale');
  v_sale text := nullif(payload->>'sale_id', '');
  v_event_id text;
  v_processed timestamptz;
  v_product text := nullif(payload->>'product_id', '');
  v_email text := lower(nullif(trim(coalesce(payload->>'email', '')), ''));
  v_sub text := nullif(payload->>'subscription_id', '');
  v_owner uuid;
  v_plan text;
  v_interval text;
  v_period interval;
begin
  if v_sale is null then
    return jsonb_build_object('ok', false, 'error', 'missing_sale_id');
  end if;

  v_event_id := v_kind || ':' || v_sale;

  select processed_at into v_processed
    from public.billing_events
    where id = v_event_id;

  if v_processed is not null then
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;

  insert into public.billing_events (id, event, payload)
  values (v_event_id, v_kind, payload)
  on conflict (id) do update set payload = excluded.payload;

  -- The account: the u= parameter from our checkout link first, then the email
  -- the buyer used at Gumroad.
  select u.id into v_owner
    from auth.users u
    where u.id::text = nullif(payload->'url_params'->>'u', '')
    limit 1;

  if v_owner is null and v_email is not null then
    select u.id into v_owner
      from auth.users u
      where lower(u.email) = v_email
      order by u.created_at
      limit 1;
  end if;

  select plan, billing_interval into v_plan, v_interval
    from public.billing_plans
    where gumroad_product_id = v_product
    limit 1;

  if v_owner is null or v_plan is null then
    update public.billing_events set processed_at = now() where id = v_event_id;
    return jsonb_build_object(
      'ok', false,
      'error', case when v_owner is null then 'no_account' else 'unknown_product' end,
      'sale_id', v_sale
    );
  end if;

  v_period := case when v_interval = 'year' then interval '1 year' else interval '1 month' end;

  if v_kind in ('sale', 'subscription_restarted') then
    -- A newer membership replaces whichever one was live before it.
    update public.subscriptions
       set status = 'cancelled', updated_at = now()
     where owner_id = v_owner
       and status in ('pending', 'active', 'past_due')
       and coalesce(gumroad_subscription_id, '') <> coalesce(v_sub, '');

    insert into public.subscriptions (
      owner_id, plan, billing_interval, status, provider,
      gumroad_sale_id, gumroad_subscription_id, buyer_email, current_period_end
    ) values (
      v_owner, v_plan, coalesce(v_interval, 'month'), 'active', 'gumroad',
      v_sale, v_sub, v_email,
      greatest(now(), coalesce((
        select s.current_period_end
        from public.subscriptions s
        where s.gumroad_subscription_id = v_sub
      ), now())) + v_period
    )
    on conflict (gumroad_subscription_id) do update set
      owner_id = excluded.owner_id,
      plan = excluded.plan,
      billing_interval = excluded.billing_interval,
      status = 'active',
      buyer_email = excluded.buyer_email,
      gumroad_sale_id = excluded.gumroad_sale_id,
      current_period_end = excluded.current_period_end,
      cancel_at_period_end = false,
      cancelled_at = null,
      updated_at = now();

  elsif v_kind = 'cancellation' then
    -- Cancelled at Gumroad, still paid until the period ends.
    update public.subscriptions
       set cancel_at_period_end = true, updated_at = now()
     where gumroad_subscription_id = v_sub;

  elsif v_kind in ('subscription_ended', 'refund', 'dispute') then
    update public.subscriptions
       set status = 'expired',
           cancelled_at = now(),
           current_period_end = case
             when v_kind = 'subscription_ended' then current_period_end
             else now()
           end,
           updated_at = now()
     where gumroad_subscription_id = v_sub;
  end if;

  update public.billing_events set processed_at = now() where id = v_event_id;

  return jsonb_build_object('ok', true, 'owner_id', v_owner, 'plan', v_plan);
end
$$;

revoke all on function public.apply_gumroad_sale(jsonb) from public, anon, authenticated;
grant execute on function public.apply_gumroad_sale(jsonb) to service_role;

commit;
