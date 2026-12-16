-- Enforce the authenticator code on the API, not only in the page.
-- A user with a verified TOTP factor must present an aal2 token. A password
-- sign-in alone gives an aal1 token, so direct REST calls with it are refused.
-- Accounts without a verified factor keep working as before.

create or replace function public.mfa_ok()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is null
    or not exists (
      select 1
      from auth.mfa_factors f
      where f.user_id = auth.uid()
        and f.status = 'verified'
        and f.factor_type = 'totp'
    )
    or coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
$$;

-- Admin rights only count at aal2 for an account that has a verified factor.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = 'public', 'pg_temp'
as $$
  select public.mfa_ok()
    and exists (select 1 from public.admin_users where user_id = auth.uid())
$$;

create or replace function public.verification_me()
returns jsonb
language plpgsql
stable security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_page uuid;
  v_row jsonb;
begin
  if auth.uid() is null then raise exception 'signed_out'; end if;
  if not public.mfa_ok() then raise exception 'mfa_required'; end if;
  select id into v_page from public.pages where owner_id = auth.uid();
  if v_page is null then
    return jsonb_build_object('status', 'none', 'socials', '[]'::jsonb);
  end if;
  select jsonb_build_object('id', r.id, 'status', r.status, 'email', r.email, 'socials', r.socials, 'note', r.note, 'submittedAt', r.created_at, 'reviewedAt', r.reviewed_at)
    into v_row
    from public.verification_requests r
    where r.page_id = v_page
    order by r.created_at desc
    limit 1;
  return coalesce(v_row, jsonb_build_object('status', 'none', 'socials', '[]'::jsonb));
end
$$;

create or replace function public.verification_submit(p_email text, p_socials jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_page public.pages%rowtype;
  v_email text := lower(trim(coalesce(p_email, '')));
  v_id uuid;
  v_qualified boolean;
begin
  if auth.uid() is null then raise exception 'signed_out'; end if;
  if not public.mfa_ok() then raise exception 'mfa_required'; end if;
  if position('@' in v_email) < 2 or position('.' in v_email) = 0 then raise exception 'invalid_email'; end if;
  if p_socials is null or jsonb_typeof(p_socials) <> 'array' or jsonb_array_length(p_socials) = 0 then raise exception 'socials_required'; end if;
  select * into v_page from public.pages where owner_id = auth.uid();
  if not found then raise exception 'no_page'; end if;
  select exists (
    select 1 from jsonb_array_elements(p_socials) entry
    where coalesce(trim(entry->>'handle'), '') <> ''
      and case when (entry->>'followers') ~ '^[0-9]{1,12}$' then (entry->>'followers')::bigint else 0 end >= 25000
  ) into v_qualified;
  if not v_qualified then raise exception 'below_threshold'; end if;
  delete from public.verification_requests where page_id = v_page.id and status = 'pending';
  insert into public.verification_requests (page_id, owner_id, email, socials) values (v_page.id, auth.uid(), v_email, p_socials) returning id into v_id;
  delete from public.page_socials where page_id = v_page.id;
  insert into public.page_socials (page_id, platform, handle, position)
  select v_page.id, entry->>'platform', trim(entry->>'handle'), (ord - 1)::int
  from jsonb_array_elements(p_socials) with ordinality as rows(entry, ord)
  where coalesce(trim(entry->>'handle'), '') <> '';
  return jsonb_build_object('ok', true, 'id', v_id);
end
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'pages', 'page_products', 'page_links', 'page_socials', 'page_connects',
    'page_events', 'page_tools', 'subscriptions', 'verification_requests'
  ]
  loop
    execute format('drop policy if exists %I on public.%I', t || '_mfa_aal2', t);
    execute format(
      'create policy %I on public.%I as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok())',
      t || '_mfa_aal2', t
    );
  end loop;
end
$$;
