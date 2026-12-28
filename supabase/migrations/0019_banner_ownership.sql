-- ============================================================
-- 0019_banner_ownership.sql — the buyer can see their banner
--
-- The banner product shipped half-connected: the buyer's money
-- lands in payments (purpose='banner_ad'), the creative lives in
-- banners, but nothing tied the two together — so a buyer could
-- never see from their own dashboard that the banner was
-- published, or when it expires.
--
--   banners.buyer_id   = who bought it. RLS lets them read the row
--                        in ANY state (scheduled / live / paused /
--                        ended), which is exactly the dashboard
--                        view ("Your banner ads" on /my-ads).
--   banners.payment_id = which payment it fulfils, so a buyer with
--                        several banner orders sees each one right.
--
-- Purely additive and idempotent: before this runs the dashboard
-- shows the payment as "paid — artwork being prepared"; after it,
-- the published status and the expiry countdown light up. Public
-- reads are unchanged — the existing policy still only exposes
-- live banners; this one only ever adds the owner's own row.
-- ============================================================

alter table public.banners
  add column if not exists buyer_id uuid
    references auth.users(id) on delete set null,
  add column if not exists payment_id uuid
    references public.payments(id) on delete set null;

create index if not exists banners_buyer_idx
  on public.banners (buyer_id);

drop policy if exists "Buyers can read their own banners" on public.banners;
create policy "Buyers can read their own banners"
  on public.banners for select
  using (buyer_id = (select auth.uid()));
