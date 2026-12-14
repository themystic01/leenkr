-- Handles nobody can claim. The brand handle and the studio route words live
-- here, so the browser, the API and the database all agree on one list.
create table if not exists public.reserved_handles (
  handle text primary key,
  note text,
  created_at timestamptz not null default now(),
  -- Route words such as 'p' are shorter than a claimable handle, so the shape
  -- check is loose on purpose.
  constraint reserved_handles_shape check (handle ~ '^[a-z0-9_-]{1,24}$')
);

alter table public.reserved_handles enable row level security;

drop policy if exists reserved_handles_read on public.reserved_handles;
create policy reserved_handles_read on public.reserved_handles
  for select using (true);

insert into public.reserved_handles (handle, note) values
  ('leenkr', 'Brand handle. Team only.'),
  ('login', 'Studio route'),
  ('signup', 'Studio route'),
  ('onboarding', 'Studio route'),
  ('dashboard', 'Studio route'),
  ('pricing', 'Marketing route'),
  ('home', 'Marketing route'),
  ('p', 'Studio route'),
  ('profile', 'Studio route'),
  ('products', 'Studio route'),
  ('links', 'Studio route'),
  ('connect', 'Studio route'),
  ('settings', 'Studio route'),
  ('analytics', 'Studio route'),
  ('insight', 'Studio route'),
  ('tools', 'Studio route'),
  ('verify', 'Studio route')
on conflict (handle) do nothing;
