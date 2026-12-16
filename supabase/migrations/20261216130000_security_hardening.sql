-- Security hardening for page_tools and page_events.
--
-- 1. page_tools had an insert policy that only checked "page is published", so
--    any caller could add rows to someone else's page. Writes are now owner
--    only, same as page_links and page_products.
-- 2. page_events accepts anonymous inserts for analytics. Restrict it to live
--    pages (not suspended), allow only view/click rows, and cap inserts per
--    page at 300 per minute so one caller cannot flood the table or distort
--    the numbers without limit.

create or replace function public.page_events_rate_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if (
    select count(*)
    from public.page_events
    where page_id = new.page_id
      and created_at > now() - interval '1 minute'
  ) >= 300 then
    raise exception 'Too many events for this page. Try again in a minute.'
      using errcode = 'check_violation', hint = 'rate_limited';
  end if;
  return new;
end
$$;

drop trigger if exists page_events_rate_guard on public.page_events;
create trigger page_events_rate_guard
  before insert on public.page_events
  for each row execute function public.page_events_rate_guard();

alter table public.page_events
  add constraint page_events_kind_check check (kind in ('view', 'click'));

drop policy if exists page_tools_insert on public.page_tools;
drop policy if exists page_tools_write on public.page_tools;
create policy page_tools_write on public.page_tools
  for all
  using (exists (
    select 1 from public.pages p
    where p.id = page_tools.page_id and p.owner_id = auth.uid()
  ))
  with check (exists (
    select 1 from public.pages p
    where p.id = page_tools.page_id and p.owner_id = auth.uid()
  ));

drop policy if exists page_events_insert on public.page_events;
create policy page_events_insert on public.page_events
  for insert
  with check (exists (
    select 1 from public.pages p
    where p.id = page_events.page_id
      and p.published
      and p.suspended_at is null
  ));
