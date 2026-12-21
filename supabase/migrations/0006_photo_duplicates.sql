-- Phase 9: duplicate-photo protection
-- Run this in the Supabase SQL Editor (Dashboard → SQL Editor → New query → Run)

-- One row per uploaded photo's perceptual hash. Lets us ask:
--   "has anyone already uploaded this exact picture?"
create table if not exists public.photos (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  listing_id uuid references public.listings(id) on delete cascade,
  hash text not null,
  created_at timestamptz not null default now()
);

create index if not exists photos_hash_idx on public.photos (hash);
create index if not exists photos_owner_idx on public.photos (owner_id);

alter table public.photos enable row level security;

create policy "Users can view their own photo hashes"
  on public.photos for select
  using (auth.uid() = owner_id);

create policy "Users can record their photo hashes"
  on public.photos for insert
  with check (auth.uid() = owner_id);

create policy "Users can link their photos to their listings"
  on public.photos for update
  using (auth.uid() = owner_id);

-- Duplicate check that can see across users (RLS would hide other people's
-- rows). Returns the user id of whoever uploaded this picture first, or null.
create or replace function public.photo_owner(p_hash text)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select owner_id from public.photos where hash = p_hash limit 1;
$$;

-- Let PostgREST pick up the new table + function immediately
notify pgrst, 'reload schema';
