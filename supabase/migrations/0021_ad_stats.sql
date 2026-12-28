-- ============================================================
-- 0021_ad_stats.sql — seller-facing view/click counters
--
-- My ads gains "N views · M clicks" per ad so sellers can watch
-- their ads work:
--
--   * two additive counter columns on listings (default 0);
--   * bump_listing_stat(p_id, p_kind) — an ATOMIC increment.
--     Reading the counter and writing it back through PostgREST
--     would lose counts under concurrency, so the += happens in
--     the database. SECURITY DEFINER + explicit grants: only the
--     server's service role may execute it, so the public anon
--     key cannot inflate anyone's numbers. Only 'active' ads
--     count — the public cannot even see any other status (the
--     0007 policy), so a removed/pending ad gets no stranger
--     traffic to count anyway.
--
-- The counting itself lives in POST /api/track: the browser
-- sends a beacon (view = listing page mount, click = "Chat with
-- seller" pressed), the route drops obvious bots and calls this
-- function with the service role.
--
-- ADDITIVE + idempotent — safe to re-run. The site works before
-- this runs: the UI simply shows no stats line until RUN-14 has
-- run (the columns don't exist yet, which the app treats as
-- "not tracked yet").
-- ============================================================

alter table public.listings
  add column if not exists views_count integer not null default 0,
  add column if not exists clicks_count integer not null default 0;

create or replace function public.bump_listing_stat(p_id uuid, p_kind text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_kind = 'view' then
    update public.listings
       set views_count = views_count + 1
     where id = p_id and status = 'active';
  elsif p_kind = 'click' then
    update public.listings
       set clicks_count = clicks_count + 1
     where id = p_id and status = 'active';
  end if;
end;
$$;

-- Only the server (service role) may call it — revoke the default
-- Supabase grants from everyone else, then grant it back to the
-- one role that needs it.
revoke execute on function public.bump_listing_stat(uuid, text)
  from public, anon, authenticated;
grant execute on function public.bump_listing_stat(uuid, text)
  to service_role;
