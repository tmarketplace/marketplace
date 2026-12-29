-- ============================================================
-- RUN-19 — "Beat Jiji in Yaba": swap deals, 3-way condition,
--          campus & landmark proximity tags.
--
-- 1. Swap (deal_type): sale | swap. A swap ad may ask for cash
--    on top (optional price) or be a straight barter (null price).
--    Sale ads still require a price.
-- 2. Condition: Brand New / Foreign Used / Locally Used. Existing
--    rows are relabelled (New -> brand_new, Used -> locally_used).
--    The moderation trigger is parked for those two UPDATEs so a
--    relabel never re-queues (or un-rejects) a live ad.
-- 3. Landmarks: poster-picked campus/landmark tags (seeded with
--    the Yaba trio), publicly readable and filterable.
-- ============================================================

-- ============================================================
-- 1. SWAP — deal_type column + price rules
-- ============================================================
alter table public.listings
  add column if not exists deal_type text not null default 'sale';

alter table public.listings
  drop constraint if exists listings_deal_type_check;
alter table public.listings
  add constraint listings_deal_type_check
  check (deal_type in ('sale', 'swap'));

-- Price becomes optional: a pure swap wants no cash at all. The
-- combined check keeps sale ads honest (still must be priced,
-- still non-negative) while swap ads may show a cash-wanted
-- amount or none.
alter table public.listings alter column price drop not null;

alter table public.listings
  drop constraint if exists listings_price_check;
alter table public.listings
  add constraint listings_price_check
  check (
    (price is null or price >= 0)
    and (
      (deal_type = 'sale' and price is not null)
      or deal_type = 'swap'
    )
  );

-- ============================================================
-- 2. CONDITION — brand new / foreign used / locally used
-- ============================================================
-- Swap the constraint FIRST. The relabel below writes 'brand_new' /
-- 'locally_used', which the OLD two-value check rejects (RUN-19 v1
-- ran the relabel first and died on 23514). Dropping first leaves
-- condition briefly unchecked inside this transaction; the new check
-- goes on after the relabel and validates the already-migrated rows.
alter table public.listings
  drop constraint if exists listings_condition_check;

-- Relabel the old two-value world. moderate_listing() treats a
-- changed condition as an edit of a live ad (-> pending) and
-- would even resubmit rejected ads — park it for the UPDATEs.
alter table public.listings disable trigger moderate_listing_on_write;

update public.listings set condition = 'brand_new' where condition = 'new';
update public.listings set condition = 'locally_used' where condition = 'used';

alter table public.listings enable trigger moderate_listing_on_write;

alter table public.listings
  add constraint listings_condition_check
  check (condition is null or condition in ('brand_new', 'foreign_used', 'locally_used'));

-- ============================================================
-- 3. LANDMARKS — campus & landmark proximity tags
-- ============================================================
create table if not exists public.landmarks (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  hint text,
  sort_order integer not null default 0,
  active boolean not null default true
);

create table if not exists public.listing_landmarks (
  listing_id uuid not null references public.listings (id) on delete cascade,
  landmark_id uuid not null references public.landmarks (id) on delete cascade,
  primary key (listing_id, landmark_id)
);

-- The /listings "Near …" filter looks up tags by landmark.
create index if not exists listing_landmarks_landmark_idx
  on public.listing_landmarks (landmark_id);

-- Landmarks: readable by everyone (post form + filters); only the
-- SQL editor / service role can change the list itself (no client
-- insert policy on purpose).
alter table public.landmarks enable row level security;

drop policy if exists "Anyone can view landmarks" on public.landmarks;
create policy "Anyone can view landmarks"
  on public.landmarks for select using (true);

-- Tag rows: public read (ad pages show them), written only by the
-- ad's owner — checked against listings.user_id, never a
-- client-supplied value.
alter table public.listing_landmarks enable row level security;

drop policy if exists "Anyone can view ad tags" on public.listing_landmarks;
create policy "Anyone can view ad tags"
  on public.listing_landmarks for select using (true);

drop policy if exists "Owners can tag their ads" on public.listing_landmarks;
create policy "Owners can tag their ads"
  on public.listing_landmarks for insert
  with check (
    exists (
      select 1 from public.listings l
      where l.id = listing_id and l.user_id = auth.uid()
    )
  );

drop policy if exists "Owners can untag their ads" on public.listing_landmarks;
create policy "Owners can untag their ads"
  on public.listing_landmarks for delete
  using (
    exists (
      select 1 from public.listings l
      where l.id = listing_id and l.user_id = auth.uid()
    )
  );

-- The Yaba trio — more campuses/landmarks are a one-line insert
-- into public.landmarks away (SQL editor / service role).
insert into public.landmarks (name, hint, sort_order)
values
  ('UNILAG Main Gate', 'Akoka — University of Lagos', 1),
  ('YabaTech', 'Yaba — Yaba College of Technology', 2),
  ('FCE Akoka', 'Akoka — Federal College of Education (Technical)', 3)
on conflict (name) do nothing;
