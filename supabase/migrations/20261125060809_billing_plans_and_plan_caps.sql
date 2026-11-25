-- Subscription billing for the paid plans.
--
-- Paystack owns the money; these tables own the entitlement. account_plan() is
-- the only thing the rest of the schema is allowed to ask "what plan is this
-- account on", and the caps are triggers so a creator cannot edit the client
-- and get past them.
--
-- Plan matrix (see the "Leenkr paid plans & billing spec" doc):
--   free     6 products, 10 links, external product links only (no checkout)
--   pro      10 products, unlimited links, direct selling
--   creator  50 products, unlimited links, direct selling

begin;

/* ------------------------------ 1. the plans ----------------------------- */

create table if not exists public.billing_plans (
  code text primary key,                       -- pro_monthly, creator_yearly, ...
  plan text not null check (plan in ('pro', 'creator')),
  billing_interval text not null check (billing_interval in ('month', 'year')),
  amount_kobo integer not null check (amount_kobo > 0),
  currency text not null default 'NGN',
  paystack_plan_code text unique,              -- PLN_... from Paystack
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Amounts are in kobo: NGN 6,000 -> 600000. Yearly is monthly x 12.
insert into public.billing_plans (code, plan, billing_interval, amount_kobo) values
  ('pro_monthly',     'pro',     'month',   600000),   -- NGN 6,000   (~$4)
  ('pro_yearly',      'pro',     'year',   7200000),   -- NGN 72,000  (~$48)
  ('creator_monthly', 'creator', 'month',  1350000),   -- NGN 13,500  (~$9)
  ('creator_yearly',  'creator', 'year',  16200000)    -- NGN 162,000 (~$108)
on conflict (code) do update set
  plan = excluded.plan,
  billing_interval = excluded.billing_interval,
  amount_kobo = excluded.amount_kobo,
  currency = excluded.currency;

/* --------------------------- 2. the subscriptions ------------------------ */

-- One row per subscription a creator has had. The live row is the one whose
-- status is pending/active/past_due; older rows are kept for receipts.
create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  plan text not null check (plan in ('pro', 'creator')),
  billing_interval text not null check (billing_interval in ('month', 'year')),
  status text not null default 'pending'
    check (status in ('pending', 'active', 'past_due', 'cancelled', 'expired')),
  paystack_customer_code text,
  paystack_subscription_code text,
  paystack_email_token text,
  authorization_code text,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists subscriptions_one_live_idx
  on public.subscriptions (owner_id)
  where status in ('pending', 'active', 'past_due');

create index if not exists subscriptions_owner_idx
  on public.subscriptions (owner_id, created_at desc);

-- Paystack retries webhooks. The event id is the primary key, so a retry
-- conflicts instead of activating a second time.
create table if not exists public.billing_events (
  id text primary key,                         -- event id, or reference:event
  event text not null,
  payload jsonb not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz
);

create table if not exists public.billing_charges (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid references public.subscriptions (id) on delete set null,
  owner_id uuid not null references auth.users (id) on delete cascade,
  reference text not null unique,              -- Paystack transaction reference
  amount_kobo integer not null,
  currency text not null default 'NGN',
  status text not null check (status in ('success', 'failed', 'reversed')),
  period_start timestamptz,
  period_end timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists billing_charges_owner_idx
  on public.billing_charges (owner_id, created_at desc);

/* ------------------------------- 3. RLS ---------------------------------- */

alter table public.billing_plans enable row level security;
alter table public.subscriptions enable row level security;
alter table public.billing_events enable row level security;
alter table public.billing_charges enable row level security;

-- The price list is public: the pricing page reads it, nothing writes it.
drop policy if exists billing_plans_read on public.billing_plans;
create policy billing_plans_read on public.billing_plans
  for select
  using (active);

-- A creator reads their own subscription and receipts; only the webhook
-- (service role) writes them.
drop policy if exists subscriptions_read_own on public.subscriptions;
create policy subscriptions_read_own on public.subscriptions
  for select
  using (owner_id = auth.uid());

drop policy if exists billing_charges_read_own on public.billing_charges;
create policy billing_charges_read_own on public.billing_charges
  for select
  using (owner_id = auth.uid());

-- No policies on billing_events: service role only.
revoke all on public.billing_events from anon, authenticated;
revoke all on public.billing_plans from anon, authenticated;
revoke all on public.subscriptions from anon, authenticated;
revoke all on public.billing_charges from anon, authenticated;

grant select on public.billing_plans to anon, authenticated;
grant select on public.subscriptions to authenticated;
grant select on public.billing_charges to authenticated;

/* --------------------------- 4. entitlement lookup ----------------------- */

-- The single answer to "what plan is this account on". Every gate calls this;
-- no client gets to declare its own plan.
create or replace function public.account_plan(p_owner uuid default auth.uid())
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((
    select s.plan
    from public.subscriptions s
    where s.owner_id = p_owner
      and s.status in ('active', 'past_due')
      and (s.current_period_end is null or s.current_period_end > now())
    order by s.created_at desc
    limit 1
  ), 'free');
$$;

-- past_due keeps access for the window Paystack's retries cover; the row flips
-- to cancelled on subscription.disable and to expired when the period ends.

revoke all on function public.account_plan(uuid) from public, anon;
grant execute on function public.account_plan(uuid) to authenticated;

/* ----------------------------- 5. catalogue caps ------------------------- */

-- One trigger function for both tables, keyed by TG_TABLE_NAME. Caps are
-- checked on INSERT only: a creator who downgrades keeps the products and
-- links they already have, they just cannot add another one.
create or replace function public.plan_cap_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_owner uuid;
  v_plan text;
  v_cap integer;
  v_count integer;
begin
  select owner_id into v_owner from public.pages where id = new.page_id;
  if v_owner is null then
    return new;
  end if;

  v_plan := public.account_plan(v_owner);

  if tg_table_name = 'page_products' then
    v_cap := case v_plan
      when 'creator' then 50
      when 'pro' then 10
      else 6
    end;

    select count(*) into v_count
      from public.page_products
      where page_id = new.page_id;

    if v_count >= v_cap then
      raise exception 'Your % plan includes % products. Upgrade to add more.', v_plan, v_cap
        using errcode = 'check_violation', hint = 'plan_cap:products';
    end if;

  elsif tg_table_name = 'page_links' then
    -- Links are unlimited on both paid plans.
    if v_plan = 'free' then
      select count(*) into v_count
        from public.page_links
        where page_id = new.page_id;

      if v_count >= 10 then
        raise exception 'Your free plan includes 10 links. Upgrade to add more.'
          using errcode = 'check_violation', hint = 'plan_cap:links';
      end if;
    end if;
  end if;

  return new;
end
$$;

revoke all on function public.plan_cap_guard() from public, anon, authenticated;

drop trigger if exists plan_cap_guard on public.page_products;
create trigger plan_cap_guard
  before insert on public.page_products
  for each row execute function public.plan_cap_guard();

drop trigger if exists plan_cap_guard on public.page_links;
create trigger plan_cap_guard
  before insert on public.page_links
  for each row execute function public.plan_cap_guard();

/* ------------------- 6. direct selling is a paid feature ----------------- */

-- Same function as 20261121_admin.sql, plus the plan gate: a free page has no
-- checkout, its products are outbound links only.
create or replace function public.purchase_product(p_product uuid, p_email text, p_name text, p_provider text default 'simulated')
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_product public.page_products%rowtype;
  v_page public.pages%rowtype;
  v_amount numeric(12,2);
  v_platform numeric(12,2);
  v_gateway numeric(12,2);
  v_order public.page_orders%rowtype;
begin
  select * into v_product from public.page_products where id = p_product;
  if not found then return jsonb_build_object('error','Product not found'); end if;

  select * into v_page from public.pages where id = v_product.page_id;
  if v_page.published is not true or v_page.suspended_at is not null then
    return jsonb_build_object('error','This page is not live');
  end if;

  if v_product.is_free then return jsonb_build_object('error','This product is free'); end if;

  -- Free pages showcase products and link out; only Pro and Creator take money
  -- on Leenkr.
  if public.account_plan(v_page.owner_id) = 'free' then
    return jsonb_build_object(
      'error','This creator is not selling directly on Leenkr yet',
      'code','plan_required',
      'plan','free'
    );
  end if;

  if coalesce(trim(p_email),'') = '' or position('@' in p_email) = 0 then
    return jsonb_build_object('error','Enter a valid email');
  end if;

  v_amount := v_product.price;
  if v_amount <= 0 then return jsonb_build_object('error','This product has no price'); end if;

  v_platform := round(v_amount * 0.05, 2);
  v_gateway := least(round(v_amount * 0.015 + 100, 2), 2000);
  if v_gateway >= v_amount then v_gateway := round(v_amount * 0.015, 2); end if;

  insert into public.page_orders (
    page_id, product_id, buyer_email, buyer_name, amount, currency,
    platform_fee, gateway_fee, creator_net, provider, reference, status, paid_at
  ) values (
    v_product.page_id, v_product.id, lower(trim(p_email)), nullif(trim(p_name),''),
    v_amount, coalesce(v_product.currency,'NGN'), v_platform, v_gateway,
    greatest(v_amount - v_platform - v_gateway, 0), coalesce(p_provider,'simulated'),
    'LK-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,12)), 'paid', now()
  ) returning * into v_order;

  update public.page_products
    set purchase_count = purchase_count + 1
    where id = v_product.id;

  return jsonb_build_object(
    'order_id', v_order.id,
    'reference', v_order.reference,
    'download_token', v_order.download_token,
    'amount', v_order.amount,
    'currency', v_order.currency,
    'creator_net', v_order.creator_net
  );
end
$function$;

commit;
