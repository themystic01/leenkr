-- Plan caps: let edits through, and let a public page ask the plan.
--
-- The studio writes products with `upsert`, so an edit arrives as an INSERT that
-- conflicts on id. Those rows already exist and must not count against the cap,
-- otherwise editing a product on a full page fails. Genuinely new ids still do.

begin;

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

  if tg_table_name = 'page_products' then
    if exists (select 1 from public.page_products where id = new.id) then
      return new;
    end if;
  elsif tg_table_name = 'page_links' then
    if exists (select 1 from public.page_links where id = new.id) then
      return new;
    end if;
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

-- A public page has to be able to tell whether its owner can take payment, even
-- for a signed-out visitor. The answer is only the plan label.
grant execute on function public.account_plan(uuid) to anon;

commit;
