-- The privileged-columns guard ran on UPDATE only. A creator could insert their
-- own page row with verified = true (or suspended_* set) and keep it. This adds
-- the same guard to INSERT: a new row always starts unverified and unsuspended
-- unless an operator is the one writing it.
create or replace function public.pages_guard_privileged()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if public.is_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.verified := false;
    new.suspended_at := null;
    new.suspended_reason := null;
    return new;
  end if;
  new.verified := old.verified;
  new.suspended_at := old.suspended_at;
  new.suspended_reason := old.suspended_reason;
  return new;
end
$$;
