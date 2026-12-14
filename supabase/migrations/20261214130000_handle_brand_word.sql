-- The brand word can appear anywhere in a handle, in any case, and the handle
-- is still refused. Replaced by 20261214140000_handle_brand_word_strict.sql,
-- which also drops the admin exemption and the separator gap.
create or replace function public.handle_reserved(candidate text)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select position('leenkr' in lower(trim(candidate))) > 0
    or exists (
      select 1 from public.reserved_handles where handle = lower(trim(candidate))
    )
$function$;

create or replace function public.handle_taken(candidate text)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select exists (
      select 1 from public.pages where username = lower(trim(candidate))
    )
    or (
      not public.is_admin()
      and public.handle_reserved(candidate)
    )
$function$;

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

  if public.handle_reserved(new.username) then
    raise exception 'That handle is reserved.' using errcode = '23514';
  end if;

  return new;
end
$function$;
