-- ============================================================
-- 0022_follows_profile_views.sql — profile view counter + seller follows
--
-- Two additive features Tony asked for:
--
-- 1. PROFILE VIEWS — profiles.views_count, bumped exactly like ad
--    views (0021): the browser beacon hits POST /api/track with
--    kind="profile", the route drops bots and calls
--    bump_profile_view() with the service role. Same rules: an
--    atomic increment (no lost counts), SECURITY DEFINER, execute
--    revoked from anon/authenticated so the public key cannot
--    inflate anyone's numbers. The seller profile page shows
--    "N views"; the owner's own visits never count (client-side
--    guard in ViewTracker, same as ads).
--
-- 2. FOLLOWS — anyone signed in may follow any seller (never
--    themselves: enforced twice — RLS with_check and a table
--    check constraint, because a constraint survives any future
--    policy mistake). Follows are publicly readable on purpose:
--    follower counts are social proof shown on every profile, and
--    the "sellers you follow" page reads its own rows. Unfollow is
--    limited to your own rows (RLS delete). The primary key makes
--    double-follows impossible; the seller_id index backs every
--    follower count.
--
-- ADDITIVE + idempotent — safe to re-run (policies are dropped
-- first, so re-running does not fail on duplicates). The site
-- works before this runs: profile views hide themselves, the
-- Follow button just cannot persist yet.
-- ============================================================

-- 1. PROFILE VIEWS ----------------------------------------------

alter table public.profiles
  add column if not exists views_count integer not null default 0;

create or replace function public.bump_profile_view(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.profiles
     set views_count = views_count + 1
   where id = p_id;
end;
$$;

-- Only the server (service role) may call it.
revoke execute on function public.bump_profile_view(uuid)
  from public, anon, authenticated;
grant execute on function public.bump_profile_view(uuid)
  to service_role;

-- 2. FOLLOWS ----------------------------------------------------

create table if not exists public.follows (
  follower_id uuid not null references auth.users(id) on delete cascade,
  seller_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, seller_id),
  check (follower_id <> seller_id)
);

-- Follower counts read by seller_id; the PK already covers
-- "sellers I follow" (follower_id leading column).
create index if not exists follows_seller_idx
  on public.follows (seller_id);

alter table public.follows enable row level security;

drop policy if exists "Anyone can view follows" on public.follows;
create policy "Anyone can view follows"
  on public.follows for select using (true);

drop policy if exists "Users can follow sellers" on public.follows;
create policy "Users can follow sellers"
  on public.follows for insert
  with check (auth.uid() = follower_id and auth.uid() <> seller_id);

drop policy if exists "Users can unfollow" on public.follows;
create policy "Users can unfollow"
  on public.follows for delete using (auth.uid() = follower_id);
