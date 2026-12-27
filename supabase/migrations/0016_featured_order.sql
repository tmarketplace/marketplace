-- 0016: featured-first ordering for the public lists (C1).
--
-- listings.featured_until is set when a boost is granted, but an expired
-- boost leaves its timestamp behind — sorting on the raw column would keep
-- an expired ad pinned to the top forever. This computed column is 1 only
-- while the boost is LIVE, so ordering falls back automatically when it
-- ends. PostgREST exposes it as a virtual column:
--   .order("listings_featured_rank", { ascending: false })
-- If this file hasn't been run yet, the app simply skips the featured
-- ordering and sorts newest-first as before (see the fallbacks in
-- page.tsx, listings/page.tsx and seller/[id]/page.tsx).
--
-- Idempotent: safe to run more than once.

create or replace function public.listings_featured_rank(l public.listings)
returns integer
language sql
stable
set search_path = public
as $$
  select case when l.featured_until > now() then 1 else 0 end;
$$;

grant execute on function public.listings_featured_rank(public.listings)
  to anon, authenticated, service_role;
