-- Phase 12: professional admin powers over ads
-- Run this in the Supabase SQL Editor (Dashboard → SQL Editor → New query → Run)
-- Gives admins: see every ad with its owner, delete any ad, restore hidden
-- ads, and dashboard stats. Same content as RUN-THIS-IN-SUPABASE-2.sql.

-- ============================================================
-- 1. ADMINS CAN DELETE ANY AD (owners keep their existing right)
--    Note: deleting an ad does not remove its photos from storage —
--    orphaned images are harmless and tiny.
-- ============================================================
drop policy if exists "Users can delete their own listings" on public.listings;
create policy "Users can delete their own listings"
  on public.listings for delete
  using (auth.uid() = user_id or (select public.is_admin()));

-- ============================================================
-- 2. admin_ads(): every ad (any status) with its owner's identity.
--    Returns [] for non-admins — the data never leaves the server.
-- ============================================================
create or replace function public.admin_ads()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', l.id,
        'title', l.title,
        'description', l.description,
        'price', l.price,
        'status', l.status,
        'category', l.category,
        'location', l.location,
        'image_path', l.image_path,
        'image_paths', l.image_paths,
        'created_at', l.created_at,
        'user_id', l.user_id,
        'owner_email', u.email,
        'owner_name', p.full_name
      ) order by l.created_at desc
    ),
    '[]'::jsonb
  )
  from (
    select * from public.listings
    order by created_at desc
    limit 1000
  ) l
  left join auth.users u on u.id = l.user_id
  left join public.profiles p on p.id = l.user_id
  where (select public.is_admin());
$$;

-- ============================================================
-- 3. admin_stats(): dashboard counters. null for non-admins.
-- ============================================================
create or replace function public.admin_stats()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case
    when (select public.is_admin()) then jsonb_build_object(
      'ads_total', (select count(*) from public.listings),
      'ads_active', (select count(*) from public.listings where status = 'active'),
      'ads_pending', (select count(*) from public.listings where status = 'pending'),
      'ads_sold', (select count(*) from public.listings where status = 'sold'),
      'ads_removed', (select count(*) from public.listings where status = 'removed'),
      'reports_open', (select count(*) from public.reports where status = 'open'),
      'users', (select count(*) from auth.users),
      'conversations', (select count(*) from public.conversations)
    )
    else null
  end;
$$;

-- Let PostgREST pick up the new functions immediately
notify pgrst, 'reload schema';
