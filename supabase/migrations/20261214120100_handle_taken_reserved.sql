-- handle_taken now answers for the reserved list too, unless the caller is an
-- admin. The old signature stays, so the browser needs no change.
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
      and exists (
        select 1 from public.reserved_handles where handle = lower(trim(candidate))
      )
    )
$function$;
