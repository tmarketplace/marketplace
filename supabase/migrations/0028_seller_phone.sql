-- ============================================================
-- RUN-21 — Beat Jiji Wave 2: seller contact phone (Tony, 29 Dec)
--
-- One optional, profile-level phone number per seller:
--   * the post form and the edit form get a "Contact phone"
--     field (prefilled, changeable any time);
--   * ad pages get a "Show contact" reveal — buyers tap it, see
--     the number and call back with one tap (tel: link);
--   * no phone = chat-only, exactly as the site works today.
--
-- Existing RLS already does the right thing, no policy changes:
--   * "Profiles are viewable by everyone"  -> the reveal can read it
--   * "Users can update their own profile" -> only you can change it
--     (strangers/anon touch nothing)
--
-- Additive + idempotent, safe to re-run. Nothing to backfill.
-- ============================================================

alter table public.profiles
  add column if not exists phone text;
