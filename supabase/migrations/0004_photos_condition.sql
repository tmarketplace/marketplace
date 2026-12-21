-- Phase 7: multi-photo ads + item condition
-- Run this in the Supabase SQL Editor (Dashboard → SQL Editor → New query → Run)

-- 1. MULTIPLE PHOTOS: array of storage paths (upload order = display order)
--    image_path (single) is kept for older rows; new code writes both.
alter table public.listings
  add column if not exists image_paths text[];

-- Move existing single photos into the new array
update public.listings
set image_paths = array[image_path]
where image_path is not null and image_paths is null;

-- 2. CONDITION: 'new' or 'used' — NULL for services/jobs where it makes no sense
alter table public.listings
  add column if not exists condition text
  check (condition is null or condition in ('new', 'used'));

create index if not exists listings_condition_idx on public.listings (condition);

-- Let PostgREST pick up the new columns immediately
notify pgrst, 'reload schema';
