-- Phase 4: smart moderation — trust profiles, risk rules, auto-publish
-- Run this in the Supabase SQL Editor (Dashboard → SQL Editor → New query → Run)
-- Requires 0007 (moderation), 0010 (admin foundation) and 0011 (user admin).
-- Same content as RUN-THIS-IN-SUPABASE-6.sql on the Desktop.
--
-- What changes for sellers:
--   * Trusted sellers (account >= 7 days, >= 1 ad you already approved,
--     no rejected ads, no open reports) publish instantly — no queue.
--   * Everyone else queues exactly as before.
--   * An ad you rejected/hidden (status 'removed') ALWAYS comes back
--     through the queue when edited — nobody can self-reverse a reject.
--   * A kill switch (moderation_settings.auto_publish) turns smart
--     moderation off and restores "queue everything" for everyone.
-- Staff approvals (is_admin + enforce_listing_perms) are untouched.

-- ============================================================
-- 1. SETTINGS — single-row table with the kill switch.
--    Hidden from the API (RLS on, no policies): only the
--    security-definer functions below can read or write it.
-- ============================================================
create table if not exists public.moderation_settings (
  id smallint primary key default 1 check (id = 1),
  auto_publish boolean not null default true,
  min_account_days integer not null default 7 check (min_account_days >= 0),
  min_approved_ads integer not null default 1 check (min_approved_ads >= 0),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

alter table public.moderation_settings enable row level security;

insert into public.moderation_settings (id)
values (1)
on conflict (id) do nothing;

-- ============================================================
-- 2. RISK RULES — the flags that force review no matter what.
--    Returns text[] so callers can show *why* an ad queued.
--      new_account   : seller younger than min_account_days
--      rejected_ad   : seller owns an ad you rejected/hidden
--      open_report   : an open report against the seller or their ads
-- ============================================================
create or replace function public.moderation_risk_flags(p_user_id uuid)
returns text[]
language sql
stable
security definer
set search_path = public
as $$
  select array_remove(array[
    case when exists (
      select 1 from auth.users u
      where u.id = p_user_id
        and u.created_at > now() - make_interval(
          days => coalesce(
            (select min_account_days from public.moderation_settings where id = 1),
            7))
    ) then 'new_account' end,
    case when exists (
      select 1 from public.listings l
      where l.user_id = p_user_id and l.status = 'removed'
    ) then 'rejected_ad' end,
    case when exists (
      select 1 from public.reports r
      where r.status = 'open'
        and (r.reported_user_id = p_user_id
             or exists (select 1 from public.listings l2
                        where l2.id = r.listing_id and l2.user_id = p_user_id))
    ) then 'open_report' end
  ], null);
$$;

-- ============================================================
-- 3. TRUST PROFILE — computed live (nothing to drift out of
--    sync). eligible = auto-publish may fire for this seller:
--      kill switch on, no risk flags, account old enough and
--      at least min_approved_ads ads already live/sold.
--    trusted = the pure history test (ignores the kill switch)
--    so the admin UI can still explain who *would* qualify.
-- ============================================================
create or replace function public.trust_profile(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with s as (
    select coalesce((select auto_publish from public.moderation_settings where id = 1), true)
             as auto_publish,
           coalesce((select min_account_days from public.moderation_settings where id = 1), 7)
             as min_days,
           coalesce((select min_approved_ads from public.moderation_settings where id = 1), 1)
             as min_ads
  ),
  h as (
    select
      (select count(*) from public.listings l
        where l.user_id = p_user_id and l.status in ('active','sold')) as approved_ads,
      (select count(*) from public.listings l
        where l.user_id = p_user_id and l.status = 'pending') as pending_ads,
      (select min(u.created_at) from auth.users u where u.id = p_user_id) as joined_at,
      public.moderation_risk_flags(p_user_id) as flags
  )
  select jsonb_build_object(
    'user_id', p_user_id,
    'auto_publish_on', s.auto_publish,
    'min_account_days', s.min_days,
    'min_approved_ads', s.min_ads,
    'approved_ads', h.approved_ads,
    'pending_ads', h.pending_ads,
    'joined_at', h.joined_at,
    'account_days', case
      when h.joined_at is null then 0
      else floor(extract(epoch from (now() - h.joined_at)) / 86400)::int
    end,
    'risk_flags', coalesce(h.flags, '{}'::text[]),
    'trusted', (h.flags = '{}'::text[]),
    'eligible', s.auto_publish
      and h.flags = '{}'
      and h.approved_ads >= s.min_ads
      and h.joined_at <= now() - make_interval(days => s.min_days)
  )
  from s, h;
$$;

-- ============================================================
-- 4. THE TRIGGER — replaces 0007's moderate_listing() body
--    (same function name and trigger: create or replace only).
--    Order on listings: block_suspended_ads -> enforce_listing_perms
--    -> moderate_listing_on_write (alphabetical), then AFTER
--    audit_listing_changes. We only change moderation decisions.
-- ============================================================
create or replace function public.moderate_listing()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  changed boolean;
  v_eligible boolean;
begin
  -- Staff approve, reject and edit freely (0011's enforce_listing_perms
  -- still checks their permissions for OTHER people's ads).
  if public.is_admin() then
    return new;
  end if;

  -- Taking your own ad DOWN (sold or hidden) is always allowed.
  if tg_op = 'UPDATE'
     and new.status in ('sold','removed')
     and new.status is distinct from old.status then
    return new;
  end if;

  changed := tg_op = 'UPDATE' and (
       new.title is distinct from old.title
    or new.description is distinct from old.description
    or new.price is distinct from old.price
    or new.category is distinct from old.category
    or new.location is distinct from old.location
    or new.image_path is distinct from old.image_path
    or new.image_paths is distinct from old.image_paths
    or new.condition is distinct from old.condition
    or new.property_type is distinct from old.property_type
    or new.purpose is distinct from old.purpose
    or new.bedrooms is distinct from old.bedrooms
  );

  -- Anything you rejected or hidden (status 'removed') always comes back
  -- through the queue when edited — a reject can never be self-reversed.
  if tg_op = 'UPDATE' and old.status = 'removed' then
    if changed or new.status = 'active' then
      new.status := 'pending';
    end if;
    return new;
  end if;

  -- No content change and not a publish attempt: leave it alone
  -- (mark sold is handled above; pending edits keep their status).
  if tg_op = 'UPDATE' and not changed
     and new.status = old.status then
    return new;
  end if;

  if tg_op = 'INSERT' and new.status <> 'active' then
    -- Sellers may not create ads in any status other than 'active';
    -- the app posts 'active' and smart moderation decides.
    new.status := 'pending';
    return new;
  end if;

  -- Auto-publish decision: brand-new ads and publish attempts
  -- (relist, resubmit, self-approve) from a trusted, flag-free seller
  -- with smart moderation on go live instantly. Everyone else queues.
  select coalesce(t ->> 'eligible', 'false')::boolean
    into v_eligible
    from public.trust_profile(new.user_id) t;

  if v_eligible then
    new.status := 'active';
    return new;
  end if;

  new.status := 'pending';
  return new;
end;
$$;

-- ============================================================
-- 5. SETTINGS RPCs (permission-checked, audit-logged)
-- ============================================================
create or replace function public.admin_get_moderation_settings()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when not public.has_permission('settings.manage') then null else
    (select jsonb_build_object(
        'auto_publish', s.auto_publish,
        'min_account_days', s.min_account_days,
        'min_approved_ads', s.min_approved_ads,
        'updated_at', s.updated_at
      )
      from public.moderation_settings s where s.id = 1)
  end;
$$;

create or replace function public.admin_set_moderation_settings(
  p_auto_publish boolean,
  p_min_account_days integer default null,
  p_min_approved_ads integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prev jsonb;
  v_next jsonb;
begin
  if not public.has_permission('settings.manage') then
    raise exception 'Not authorized to change settings';
  end if;

  if p_auto_publish is null then
    raise exception 'auto_publish is required';
  end if;

  select jsonb_build_object(
           'auto_publish', s.auto_publish,
           'min_account_days', s.min_account_days,
           'min_approved_ads', s.min_approved_ads
         )
    into v_prev
    from public.moderation_settings s where s.id = 1;

  update public.moderation_settings
     set auto_publish = p_auto_publish,
         min_account_days = coalesce(p_min_account_days, min_account_days),
         min_approved_ads = coalesce(p_min_approved_ads, min_approved_ads),
         updated_at = now(),
         updated_by = auth.uid()
   where id = 1;

  select jsonb_build_object(
           'auto_publish', s.auto_publish,
           'min_account_days', s.min_account_days,
           'min_approved_ads', s.min_approved_ads
         )
    into v_next
    from public.moderation_settings s where s.id = 1;

  insert into public.admin_audit_logs
    (actor_id, action, target_type, target_id, details)
  values
    (auth.uid(), 'settings.moderation', 'settings', 'moderation',
     jsonb_build_object('from', v_prev, 'to', v_next));

  return v_next;
end;
$$;

-- Queue rows can explain themselves: why did this ad wait?
create or replace function public.admin_queue_reasons()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when not public.has_permission('ads.view') then '{}'::jsonb else
    coalesce(
      jsonb_object_agg(
        l.id::text,
        jsonb_build_object(
          'flags', coalesce(p.profile -> 'risk_flags', '{}'::jsonb),
          'trusted', coalesce(p.profile -> 'trusted', 'false'::jsonb),
          'approved_ads', coalesce(p.profile -> 'approved_ads', '0'::jsonb),
          'account_days', coalesce(p.profile -> 'account_days', '0'::jsonb),
          'seller', l.user_id
        )
      ),
      '{}'::jsonb
    )
  end
  from public.listings l
  cross join lateral (
    select public.trust_profile(l.user_id) as profile
  ) p
  where l.status = 'pending';
$$;

-- Let PostgREST pick up the new functions immediately
notify pgrst, 'reload schema';

-- ============================================================
-- 6. VERIFY
--     select * from public.moderation_settings;  -- auto_publish = t
--     select public.trust_profile(auth.uid());   -- your own profile
-- ============================================================
