-- ============================================================
-- 0025_reviews_seen.sql — seller ratings & reviews + live "Seen ✓"
--
-- 1. REVIEWS — the classic marketplace trust piece: "★ 4.8 (12)"
--    on profiles and ad pages, written by buyers who actually
--    talked to the seller.
--
--    * one review per buyer-seller pair (unique constraint): you
--      rate the SELLER, not each of their ads;
--    * only buyers with a thread — and at least one message in it —
--      may review (enforced in RLS, so no fake reviews from
--      strangers; RUN-17 deleted every message-less thread, so
--      "chatted" really means chatted);
--    * self-reviews are impossible twice over (a check constraint
--      and the thread requirement — you cannot thread with
--      yourself);
--    * reviews are PUBLIC social proof, but only the author can
--      edit or delete their own;
--    * seller_rating() returns just an average and a count — no
--      review text, no reviewer identity — for the compact pill
--      on ad pages.
--
-- 2. LIVE "Seen ✓" — conversations carries the read pointers the
--    Seen indicator compares against, but until it joins the
--    realtime publication the other side only learns you read on
--    their next reload. Same guarded block as 0002.
--
-- ADDITIVE + idempotent — safe to re-run. Before this runs the
-- Reviews section renders nothing (the RPC errors into null), the
-- ad-page pill stays hidden, and test-reviews SKIPs.
-- ============================================================

-- 1. REVIEWS -----------------------------------------------------

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references auth.users(id) on delete cascade,
  -- FK to profiles (not auth.users) so the profile page can fetch
  -- reviewer names in one round trip; cascade still runs the full
  -- path (auth.users → profiles → reviews).
  reviewer_id uuid not null references public.profiles(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  body text not null default '' check (char_length(body) <= 2000),
  created_at timestamptz not null default now(),
  check (seller_id <> reviewer_id),
  -- one review per buyer-seller pair; the unique index doubles as
  -- the (seller_id, …) lookup the profile page orders by
  unique (seller_id, reviewer_id)
);

alter table public.reviews enable row level security;

-- Public social proof: anyone browsing a profile or an ad sees the
-- average and the reviews themselves.
drop policy if exists "Reviews are public" on public.reviews;
create policy "Reviews are public"
  on public.reviews for select using (true);

-- Only as yourself, only about a seller you have a real thread
-- with. The subquery runs under the caller's RLS, so a forged
-- seller_id points at conversations they are actually part of.
drop policy if exists "Buyers can review sellers they chatted with" on public.reviews;
create policy "Buyers can review sellers they chatted with"
  on public.reviews for insert
  with check (
    auth.uid() = reviewer_id
    and exists (
      select 1
      from public.conversations c
      join public.messages m on m.conversation_id = c.id
      where c.seller_id = reviews.seller_id
        and c.buyer_id = auth.uid()
    )
  );

-- Author-only edits and deletes (admins use the service role).
drop policy if exists "Authors can edit their review" on public.reviews;
create policy "Authors can edit their review"
  on public.reviews for update
  using (auth.uid() = reviewer_id)
  with check (auth.uid() = reviewer_id);

drop policy if exists "Authors can delete their review" on public.reviews;
create policy "Authors can delete their review"
  on public.reviews for delete using (auth.uid() = reviewer_id);

-- The compact "★ 4.8 (12)" pill: average + count only. Plain SQL
-- (no SECURITY DEFINER) because reviews are publicly readable —
-- there is nothing here a passer-by may not see.
create or replace function public.seller_rating(p_user_id uuid)
returns table (avg_rating numeric, review_count bigint)
language sql
stable
set search_path = public
as $$
  select
    avg(r.rating)::numeric as avg_rating,
    count(*) as review_count
  from public.reviews r
  where r.seller_id = p_user_id;
$$;

-- 2. LIVE "Seen ✓" ------------------------------------------------

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'conversations'
  ) then
    alter publication supabase_realtime add table public.conversations;
  end if;
end $$;
