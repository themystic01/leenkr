-- One rule, no list of names: a handle is refused when the brand word appears
-- in it, at the start, the middle or the end, in any case. Dashes and
-- underscores are removed first, so splitting the word does not get around it.
-- The rule applies to every account, admins included.
create or replace function public.handle_reserved(candidate text)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select position('leenkr' in regexp_replace(lower(trim(candidate)), '[^a-z0-9]', '', 'g')) > 0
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
    or public.handle_reserved(candidate)
$function$;

create or replace function public.pages_guard_reserved_handle()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  if public.handle_reserved(new.username) then
    raise exception 'That handle is reserved.' using errcode = '23514';
  end if;

  return new;
end
$function$;

-- The brand word is covered by the rule now, so its row is dropped. The table
-- keeps only the route words that must not be claimed.
delete from public.reserved_handles where handle = 'leenkr';
