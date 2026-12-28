-- ============================================================
-- 0020_banner_lifecycle.sql — delete means "removed", not "gone"
--
-- The admin's Delete button hard-deleted the banners row, which
-- destroyed the buyer link: the buyer's dashboard snapped back to
-- "Artwork being prepared" as if the money had never bought
-- anything. A deleted banner must still be *knowable* to the buyer
-- who paid for it.
--
--   status gains 'removed' — the row stays as a tombstone:
--     * the public policy only ever exposes status='active', so a
--       removed banner disappears from every page immediately
--       (no policy change needed — 'removed' simply isn't 'active');
--     * the buyer's own-read policy (0019) still returns it, so
--       /my-ads shows "Removed — this banner is no longer running"
--       instead of a misleading "artwork being prepared";
--     * admins keep full access (their policy is permission-based).
--
-- ADDITIVE + idempotent — safe to re-run. The site works before this
-- runs: Delete falls back to the old hard delete until the check
-- constraint allows 'removed'.
-- ============================================================

alter table public.banners
  drop constraint if exists banners_status_check,
  add constraint banners_status_check
    check (status in ('active', 'paused', 'removed'));
