-- A guard in the database, not only in the browser: nobody but an admin can
-- give a page a reserved handle, on insert or on rename.
create or replace function public.pages_guard_reserved_handle()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  if public.is_admin() then
    return new;
  end if;

  if exists (
    select 1 from public.reserved_handles where handle = lower(trim(new.username))
  ) then
    raise exception 'That handle is reserved.' using errcode = '23514';
  end if;

  return new;
end
$function$;

drop trigger if exists pages_reserved_handle on public.pages;
create trigger pages_reserved_handle
  before insert or update of username on public.pages
  for each row execute function public.pages_guard_reserved_handle();
