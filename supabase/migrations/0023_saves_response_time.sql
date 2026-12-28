-- ============================================================
-- 0023_saves_response_time.sql — saved ads + seller reply speed
--
-- Three of Tony's four asks are pure UI, two need the database:
--
-- 1. SAVED ADS — a private wishlist: buyers save ads they're
--    comparing and find them on the new /saved page. Unlike
--    follows (public social proof), saves are personal: the select
--    policy only ever returns YOUR rows, so nobody can see what
--    you're shopping for. The primary key makes double-saves a
--    no-op; both foreign keys cascade, so deleting an ad or an
--    account takes its saves with it.
--
-- 2. SELLER RESPONSE STATS — "⚡ usually replies in ~2h" on
--    profiles and ads. seller_response_stats() measures, for each
--    buyer message the seller answered next, how long the seller
--    took — only for pairs where the seller's reply came within
--    48h (a reply a week later is not a response time) and only
--    over the last 90 days (so the badge reflects how they reply
--    NOW, not three years ago). SECURITY DEFINER so buyers can read
--    the aggregate without being able to read the messages
--    themselves; it returns nothing per-conversation — just an
--    average and a count. The UI hides the badge below 3 replies
--    (display-side: one lucky answer is not a habit).
--
-- ADDITIVE + idempotent — safe to re-run. The site works before
-- this runs: Save buttons just cannot persist, the badge stays
-- hidden (the RPC errors into null), similar ads and share buttons
-- are unaffected.
-- ============================================================

-- 1. SAVED ADS --------------------------------------------------

create table if not exists public.saves (
  user_id uuid not null references auth.users(id) on delete cascade,
  listing_id uuid not null references public.listings(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, listing_id)
);

alter table public.saves enable row level security;

-- Private by design: only your own saves come back.
drop policy if exists "Users can save ads" on public.saves;
create policy "Users can save ads"
  on public.saves for insert with check (auth.uid() = user_id);

drop policy if exists "Users can view their own saves" on public.saves;
create policy "Users can view their own saves"
  on public.saves for select using (auth.uid() = user_id);

drop policy if exists "Users can unsave" on public.saves;
create policy "Users can unsave"
  on public.saves for delete using (auth.uid() = user_id);

-- 2. SELLER RESPONSE STATS ---------------------------------------

create or replace function public.seller_response_stats(p_user_id uuid)
returns table (avg_minutes numeric, reply_count bigint)
language sql
stable
security definer
set search_path = public
as $$
  with events as (
    -- every message in this seller's conversations, paired with the
    -- message that immediately followed it
    select
      m.sender_id,
      m.created_at,
      lead(m.sender_id) over (
        partition by m.conversation_id
        order by m.created_at, m.id
      ) as next_sender,
      lead(m.created_at) over (
        partition by m.conversation_id
        order by m.created_at, m.id
      ) as next_at
    from public.messages m
    join public.conversations c on c.id = m.conversation_id
    where c.seller_id = p_user_id
  )
  -- a "reply" is a buyer message the seller answered next, within
  -- 48 hours, over the last 90 days
  select
    avg(extract(epoch from (next_at - created_at)) / 60.0)::numeric
      as avg_minutes,
    count(*) as reply_count
  from events
  where sender_id <> p_user_id
    and next_sender = p_user_id
    and next_at - created_at <= interval '48 hours'
    and created_at >= now() - interval '90 days';
$$;
