-- Phase 8: Real Estate gets property-specific fields (instead of New/Used)
-- Run this in the Supabase SQL Editor (Dashboard → SQL Editor → New query → Run)

-- What's being let/sold: Apartment, Duplex, Land, Bungalow, etc. (free text;
-- the posting form provides a dropdown)
alter table public.listings
  add column if not exists property_type text;

-- 'sale' = for sale, 'rent' = rental. NULL for non-property ads.
alter table public.listings
  add column if not exists purpose text
  check (purpose is null or purpose in ('sale', 'rent'));

-- Bedroom count: 0 = self-contain/studio. NULL for land and non-property ads.
alter table public.listings
  add column if not exists bedrooms smallint
  check (bedrooms is null or (bedrooms >= 0 and bedrooms <= 100));

create index if not exists listings_purpose_idx on public.listings (purpose);

-- Let PostgREST pick up the new columns immediately
notify pgrst, 'reload schema';
