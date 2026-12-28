-- ============================================================
-- 0018 — PRODUCT UPGRADE (Promote 3): Featured Ad tiers, Top Ad,
--         Pro monthly/annual, Banner ads, /pricing page
-- Run this in the Supabase SQL Editor (Dashboard → SQL Editor → New query → Run)
-- Requires 0015 (payments core), 0016 (featured rank), 0017 (bank transfer).
-- Same content as RUN-THIS-IN-SUPABASE-11.sql on the Desktop.
--
-- Everything here is ADDITIVE — no renames — so the site and the test
-- suite keep working both BEFORE and AFTER this file runs:
--   featured_kobo = Featured Ad, 30-day tier (kept: was the only tier)
--   + featured_7_kobo / featured_14_kobo = the two new tiers
--   pro_kobo      = Pro seller, monthly (kept)
--   + pro_annual_kobo (first run seeds it = monthly x 10; changeable)
--   + top_ad_kobo / top_ad_days = Top Ad: ranks the ad higher in
--     search results (below Featured, above normal ads) while
--     listings.top_until is in the future
--   + banner_kobo = Banner advertising (admin-managed fulfilment:
--     buyer pays purpose='banner_ad', admin uploads from /admin/banners)
--   payments.purpose gains 'top_ad' and 'banner_ad'
--   payments.days = the boost length bought (7/14/30/365)
--   listings.top_until + listings_top_rank() = Top Ad ordering
--   banners table + public 'banners' storage bucket
--
-- After running: set the NEW prices (7-day, 14-day, Top Ad, Banner;
-- annual is seeded at monthly x 10) on /admin/payments.
-- Idempotent: safe to run more than once.
-- ============================================================

-- ------------------------------------------------------------
-- 1. PRICING SETTINGS — new price columns on the single row.
-- ------------------------------------------------------------
alter table public.premium_settings
  add column if not exists featured_7_kobo integer not null default 0,
  add column if not exists featured_14_kobo integer not null default 0,
  add column if not exists pro_annual_kobo integer not null default 0,
  add column if not exists top_ad_kobo integer not null default 0,
  add column if not exists top_ad_days integer not null default 30,
  add column if not exists banner_kobo integer not null default 0;

alter table public.premium_settings
  drop constraint if exists premium_settings_new_prices_check,
  add constraint premium_settings_new_prices_check check (
    featured_7_kobo >= 0 and featured_14_kobo >= 0
    and pro_annual_kobo >= 0 and top_ad_kobo >= 0 and banner_kobo >= 0);

alter table public.premium_settings
  drop constraint if exists premium_settings_top_ad_days_check,
  add constraint premium_settings_top_ad_days_check check (top_ad_days > 0);

-- One-time seed for the annual Pro price: 10 months = 1 year.
-- (Guarded on 0, so re-runs never clobber an admin's own value.)
update public.premium_settings
   set pro_annual_kobo = pro_kobo * 10
 where pro_annual_kobo = 0 and pro_kobo > 0;

-- ------------------------------------------------------------
-- 2. PAYMENTS — two new purposes + the boost length column.
-- ------------------------------------------------------------
alter table public.payments add column if not exists days integer;

alter table public.payments
  drop constraint if exists payments_days_check,
  add constraint payments_days_check check (days is null or days > 0);

alter table public.payments
  drop constraint if exists payments_purpose_check,
  add constraint payments_purpose_check
    check (purpose in
      ('post_fee','featured_ad','pro_seller','ad_allowance','top_ad','banner_ad'));

-- ------------------------------------------------------------
-- 3. ENTITLEMENTS — kind list gains top_ad; a top_ad entitlement
--    must be scoped to an ad, exactly like featured_ad.
-- ------------------------------------------------------------
alter table public.entitlements
  drop constraint if exists entitlements_kind_check,
  add constraint entitlements_kind_check
    check (kind in ('featured_ad','pro_seller','ad_allowance','top_ad'));

alter table public.entitlements
  drop constraint if exists entitlements_top_listing_check,
  add constraint entitlements_top_listing_check
    check (kind <> 'top_ad' or listing_id is not null);

-- ------------------------------------------------------------
-- 4. TOP AD ON THE AD — listings.top_until + the computed rank,
--    same pattern as 0016: an expired boost sorts back down by
--    itself, no cleanup job needed. PostgREST exposes it as
--    .order("listings_top_rank", { ascending: false }); the app
--    falls back when this file hasn't run yet.
-- ------------------------------------------------------------
alter table public.listings add column if not exists top_until timestamptz;

create index if not exists listings_top_idx
  on public.listings (top_until desc)
  where top_until is not null;

create or replace function public.listings_top_rank(l public.listings)
returns integer
language sql
stable
set search_path = public
as $$
  select case when l.top_until > now() then 1 else 0 end;
$$;

grant execute on function public.listings_top_rank(public.listings)
  to anon, authenticated, service_role;

-- ------------------------------------------------------------
-- 5. BANNERS — admin-managed advertising creative. The buyer pays
--    purpose='banner_ad' (bank transfer or card); the admin then
--    uploads the image from /admin/banners. Public rows are only
--    the LIVE ones (active + inside the date window); staff with
--    payments.manage see and manage everything.
-- ------------------------------------------------------------
create table if not exists public.banners (
  id uuid primary key default gen_random_uuid(),
  placement text not null check (placement in ('homepage','category')),
  category text,                 -- category placement: null = every category
  image_path text not null,      -- object path in the public 'banners' bucket
  link_url text,                 -- where a click on the banner goes
  start_at timestamptz not null default now(),
  end_at timestamptz,            -- null = runs until paused
  status text not null default 'active' check (status in ('active','paused')),
  notes text,                    -- who bought it / payment reference
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists banners_live_idx
  on public.banners (placement, start_at desc)
  where status = 'active';

alter table public.banners enable row level security;

drop policy if exists "Live banners are public" on public.banners;
create policy "Live banners are public"
  on public.banners for select
  using (
    (status = 'active' and start_at <= now()
      and (end_at is null or end_at >= now()))
    or (select public.has_permission('payments.manage'))
  );

drop policy if exists "Admins manage banners" on public.banners;
create policy "Admins manage banners"
  on public.banners for all
  using ((select public.has_permission('payments.manage')))
  with check ((select public.has_permission('payments.manage')));

-- Banner images: public bucket, only staff may write.
insert into storage.buckets (id, name, public)
values ('banners', 'banners', true)
on conflict (id) do update set public = true;

drop policy if exists "Banner images are publicly readable" on storage.objects;
create policy "Banner images are publicly readable"
  on storage.objects for select
  using (bucket_id = 'banners');

drop policy if exists "Admins can upload banners" on storage.objects;
create policy "Admins can upload banners"
  on storage.objects for insert
  with check (
    bucket_id = 'banners'
    and (select public.has_permission('payments.manage'))
  );

drop policy if exists "Admins can delete banners" on storage.objects;
create policy "Admins can delete banners"
  on storage.objects for delete
  using (
    bucket_id = 'banners'
    and (select public.has_permission('payments.manage'))
  );

-- ------------------------------------------------------------
-- 6. GRANT CORE — apply_entitlement_grant() gains top_ad
--    (same stacking rule as featured: buying twice extends).
-- ------------------------------------------------------------
create or replace function public.apply_entitlement_grant(
  p_user_id uuid,
  p_kind text,
  p_days integer default 30,
  p_quantity integer default 1,
  p_listing_id uuid default null,
  p_source text default 'paystack',
  p_payment_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_days integer := coalesce(p_days, 30);
  v_base timestamptz;
begin
  if p_user_id is null then
    raise exception 'user is required';
  end if;
  if p_kind is null
     or p_kind not in ('featured_ad','top_ad','pro_seller','ad_allowance') then
    raise exception 'Unknown entitlement kind';
  end if;
  if not exists (select 1 from auth.users where id = p_user_id) then
    raise exception 'User not found';
  end if;

  if p_kind in ('featured_ad','top_ad') then
    if p_listing_id is null then
      raise exception '%', case when p_kind = 'top_ad'
        then 'Choose an ad to boost' else 'Choose an ad to feature' end;
    end if;
    if not exists (
      select 1 from public.listings where id = p_listing_id and user_id = p_user_id
    ) then
      raise exception 'That ad does not belong to this user';
    end if;
    -- Stack from the current end: buying twice extends, never overlaps.
    v_base := greatest(now(), coalesce(
      (select max(expires_at) from public.entitlements
        where kind = p_kind and listing_id = p_listing_id
          and expires_at > now()), now()));
    insert into public.entitlements
      (user_id, kind, listing_id, quantity, expires_at, source, payment_id)
    values
      (p_user_id, p_kind, p_listing_id, 1,
       v_base + v_days * interval '1 day', p_source, p_payment_id)
    returning id into v_id;
    if p_kind = 'featured_ad' then
      update public.listings
         set featured_until = v_base + v_days * interval '1 day'
       where id = p_listing_id;
    else
      update public.listings
         set top_until = v_base + v_days * interval '1 day'
       where id = p_listing_id;
    end if;

  elsif p_kind = 'pro_seller' then
    -- Same stacking rule for the Pro badge (30 = monthly, 365 = annual).
    v_base := greatest(now(), coalesce(
      (select max(expires_at) from public.entitlements
        where user_id = p_user_id and kind = 'pro_seller'
          and expires_at > now()), now()));
    insert into public.entitlements
      (user_id, kind, quantity, expires_at, source, payment_id)
    values
      (p_user_id, 'pro_seller', 1,
       v_base + v_days * interval '1 day', p_source, p_payment_id)
    returning id into v_id;

  else -- ad_allowance: a finite number of posts, never expires
    insert into public.entitlements
      (user_id, kind, quantity, expires_at, source, payment_id)
    values
      (p_user_id, 'ad_allowance', greatest(coalesce(p_quantity, 1), 1),
       null, p_source, p_payment_id)
    returning id into v_id;
  end if;

  return v_id;
end;
$$;

-- Lock the core away from the API: only the security-definer callers
-- (create_payment_order, settle_payment_order, admin_grant_entitlement,
-- all running as the function owner) may execute it.
revoke execute on function public.apply_entitlement_grant(
  uuid, text, integer, integer, uuid, text, uuid
) from public, anon, authenticated, service_role;

-- ------------------------------------------------------------
-- 7. ORDER CREATION — create_payment_order() gains p_days and
--    the two new purposes. Signature changes, so the old 3-arg
--    overload is dropped first (same PostgREST ambiguity rule as
--    0017). The old callers that don't pass p_days keep working:
--    it defaults to null = "the standard tier" (30d featured,
--    monthly Pro). The price is always read server-side.
-- ------------------------------------------------------------
drop function if exists public.create_payment_order(text, uuid, text);

create function public.create_payment_order(
  p_purpose text,
  p_listing_id uuid default null,
  p_category text default null,
  p_days integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_amount integer := 0;
  v_quantity integer := 1;
  v_days integer := null;
  v_reference text;
  v_order_id uuid;
begin
  if v_user is null then
    raise exception 'Sign in first';
  end if;
  if p_purpose is null
     or p_purpose not in
       ('post_fee','featured_ad','pro_seller','ad_allowance','top_ad','banner_ad') then
    raise exception 'Unknown payment purpose';
  end if;

  -- Every boost that hangs off an ad validates ownership first.
  if p_purpose in ('featured_ad','top_ad') then
    if p_listing_id is null then
      raise exception '%', case when p_purpose = 'top_ad'
        then 'Choose an ad to boost' else 'Choose an ad to feature' end;
    end if;
    if not exists (
      select 1 from public.listings where id = p_listing_id and user_id = v_user
    ) then
      raise exception 'That ad is not yours';
    end if;
  end if;

  if p_purpose = 'featured_ad' then
    v_days := coalesce(p_days, 30);
    if v_days not in (7, 14, 30) then
      raise exception 'Featured Ads run for 7, 14 or 30 days';
    end if;
    v_amount := case v_days
      when 7 then coalesce((select featured_7_kobo
                             from public.premium_settings where id = 1), 0)
      when 14 then coalesce((select featured_14_kobo
                              from public.premium_settings where id = 1), 0)
      else coalesce((select featured_kobo
                      from public.premium_settings where id = 1), 0)
    end;

  elsif p_purpose = 'top_ad' then
    -- Duration comes from the settings row; the client never sends it.
    v_days := coalesce((select top_ad_days
                         from public.premium_settings where id = 1), 30);
    if v_days < 1 then
      v_days := 30;
    end if;
    v_amount := coalesce((select top_ad_kobo
                           from public.premium_settings where id = 1), 0);

  elsif p_purpose = 'pro_seller' then
    v_days := coalesce(p_days, 30);
    if v_days not in (30, 365) then
      raise exception 'Pro is a monthly (30 days) or annual (365 days) subscription';
    end if;
    v_amount := case when v_days = 365
      then coalesce((select pro_annual_kobo
                      from public.premium_settings where id = 1), 0)
      else coalesce((select pro_kobo
                      from public.premium_settings where id = 1), 0)
    end;

  elsif p_purpose = 'ad_allowance' then
    v_amount := coalesce((select pack_kobo
                           from public.premium_settings where id = 1), 0);
    v_quantity := coalesce((select pack_size
                             from public.premium_settings where id = 1), 1);

  elsif p_purpose = 'banner_ad' then
    v_amount := coalesce((select banner_kobo
                           from public.premium_settings where id = 1), 0);

  elsif p_purpose = 'post_fee' then
    if p_category is null or p_category = '' then
      raise exception 'Choose a category';
    end if;
    if not exists (select 1 from public.categories where name = p_category) then
      raise exception 'Unknown category';
    end if;
    v_amount := coalesce(
      (select post_fee_kobo from public.categories where name = p_category), 0);
    if v_amount = 0 then
      raise exception 'This category is free to post in';
    end if;
  end if;

  v_reference := 'TNL-' || gen_random_uuid()::text;

  insert into public.payments
    (user_id, reference, purpose, amount_kobo, listing_id, category, quantity, days)
  values
    (v_user, v_reference, p_purpose, v_amount, p_listing_id, p_category,
     v_quantity, v_days)
  returning id into v_order_id;

  if v_amount = 0 then
    -- Nothing to pay: grant straight away (still recorded as a 0-kobo
    -- successful payment so the finance view shows every grant).
    update public.payments
       set status = 'success', paid_at = now()
     where id = v_order_id;
    -- banner_ad has no entitlement — the payment row IS the record of
    -- the request; fulfilment happens when the admin uploads the banner.
    if p_purpose not in ('post_fee','banner_ad') then
      perform public.apply_entitlement_grant(
        v_user, p_purpose, v_days, v_quantity, p_listing_id,
        'paystack', v_order_id);
    end if;
    return jsonb_build_object(
      'status', 'granted', 'reference', v_reference,
      'purpose', p_purpose, 'amount_kobo', 0, 'days', v_days,
      'granted', p_purpose not in ('post_fee','banner_ad'));
  end if;

  return jsonb_build_object(
    'status', 'pending', 'reference', v_reference,
    'purpose', p_purpose, 'amount_kobo', v_amount,
    'currency', 'NGN', 'days', v_days);
end;
$$;

-- ------------------------------------------------------------
-- 8. SETTLEMENT — settle_payment_order() reads the boost length
--    off the order (payments.days) instead of assuming 30, keeps
--    the money recorded when the ad was deleted mid-checkout, and
--    never grants anything for a banner (admin fulfilment).
-- ------------------------------------------------------------
create or replace function public.settle_payment_order(
  p_reference text,
  p_amount_kobo integer,
  p_raw jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'));
  v_payment public.payments%rowtype;
begin
  if v_role is not null and v_role <> 'service_role'
     and not public.has_permission('payments.manage') then
    raise exception 'Server-side payments only';
  end if;
  if p_reference is null then
    raise exception 'reference is required';
  end if;

  select * into v_payment
    from public.payments
   where reference = p_reference
   for update;

  if not found then
    raise exception 'Unknown payment reference';
  end if;

  if v_payment.status = 'success' then
    return jsonb_build_object(
      'reference', p_reference, 'status', 'success', 'already', true);
  end if;

  if v_payment.status = 'failed' then
    -- Failed orders are terminal (a mismatch marks them failed below).
    return jsonb_build_object(
      'reference', p_reference, 'status', 'failed',
      'error', 'order already failed');
  end if;

  if p_amount_kobo is distinct from v_payment.amount_kobo then
    -- Return, don't raise: an exception would roll this very UPDATE back.
    update public.payments
       set status = 'failed', raw = p_raw
     where id = v_payment.id;
    return jsonb_build_object(
      'reference', p_reference, 'status', 'failed',
      'error', 'amount mismatch');
  end if;

  update public.payments
     set status = 'success', paid_at = now(), raw = coalesce(p_raw, raw)
   where id = v_payment.id;

  -- Everything except the posting fee becomes an entitlement right away;
  -- the posting fee is claimed by the trigger when the ad is inserted.
  -- A banner order is money received with no entitlement — the admin
  -- uploads the creative from /admin/banners.
  if v_payment.purpose = 'featured_ad' or v_payment.purpose = 'top_ad' then
    if v_payment.listing_id is null then
      -- The ad was deleted while checkout was open: keep the money on the
      -- record, grant nothing (admin can refund via payments.refund).
      return jsonb_build_object(
        'reference', p_reference, 'status', 'success',
        'granted', false, 'note', 'listing no longer exists');
    end if;
  end if;

  if v_payment.purpose not in ('post_fee','banner_ad') then
    perform public.apply_entitlement_grant(
      v_payment.user_id,
      v_payment.purpose,
      coalesce(v_payment.days, 30),
      v_payment.quantity,
      v_payment.listing_id,
      'paystack',
      v_payment.id);
  end if;

  return jsonb_build_object(
    'reference', p_reference, 'status', 'success',
    'purpose', v_payment.purpose,
    'granted', v_payment.purpose not in ('post_fee','banner_ad'),
    'note', case when v_payment.purpose = 'banner_ad'
      then 'banner order paid — creative pending' end);
end;
$$;

-- ------------------------------------------------------------
-- 9. ADMIN GRANT / REVOKE — admin_grant_entitlement() gains
--    top_ad; days = 0 now revokes featured OR top boosts.
-- ------------------------------------------------------------
create or replace function public.admin_grant_entitlement(
  p_user_id uuid,
  p_kind text,
  p_days integer default 30,
  p_quantity integer default 1,
  p_listing_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'));
  v_id uuid;
begin
  if v_role is not null and v_role <> 'service_role'
     and not public.has_permission('payments.manage') then
    raise exception 'Not authorized to grant entitlements';
  end if;
  if p_user_id is null then
    raise exception 'user is required';
  end if;
  if p_kind is null
     or p_kind not in ('featured_ad','top_ad','pro_seller','ad_allowance') then
    raise exception 'Unknown entitlement kind';
  end if;

  if p_kind in ('featured_ad','top_ad') and coalesce(p_days, 0) <= 0 then
    -- Revocation path: remove the boost from the ad.
    if p_listing_id is null then
      raise exception '%', case when p_kind = 'top_ad'
        then 'Choose an ad to unboost' else 'Choose an ad to unfeature' end;
    end if;
    if not exists (select 1 from public.listings where id = p_listing_id) then
      raise exception 'Ad not found';
    end if;
    delete from public.entitlements
     where kind = p_kind and listing_id = p_listing_id
       and expires_at > now();
    if p_kind = 'featured_ad' then
      update public.listings set featured_until = null where id = p_listing_id;
    else
      update public.listings set top_until = null where id = p_listing_id;
    end if;
    insert into public.admin_audit_logs
      (actor_id, action, target_type, target_id, details)
    values
      (auth.uid(),
       case when p_kind = 'top_ad'
         then 'payment.unboost' else 'payment.unfeature' end,
       'listing', p_listing_id::text,
       jsonb_build_object('user_id', p_user_id));
    return jsonb_build_object('kind', p_kind, 'revoked', true);
  end if;

  v_id := public.apply_entitlement_grant(
    p_user_id, p_kind, p_days, p_quantity, p_listing_id, 'admin', null);

  insert into public.admin_audit_logs
    (actor_id, action, target_type, target_id, details)
  values
    (auth.uid(), 'payment.grant', 'user', p_user_id::text,
     jsonb_build_object('kind', p_kind, 'days', p_days,
                        'quantity', p_quantity, 'listing_id', p_listing_id,
                        'entitlement_id', v_id));

  return jsonb_build_object(
    'entitlement_id', v_id, 'kind', p_kind,
    'user_id', p_user_id, 'listing_id', p_listing_id);
end;
$$;

-- ------------------------------------------------------------
-- 10. PRICING SETTINGS RPCs (settings.manage, audit-logged).
--     admin_get gains the new keys; admin_set gains the new
--     params. The signature changes, so the old 8-arg overload
--     is dropped first (same PostgREST ambiguity rule as 0017).
--     NULL = leave unchanged keeps working for every caller.
-- ------------------------------------------------------------
create or replace function public.admin_get_premium_settings()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when not public.has_permission('settings.manage') then null else
    (select jsonb_build_object(
        'free_allowance', s.free_allowance,
        'featured_kobo', s.featured_kobo,
        'featured_7_kobo', s.featured_7_kobo,
        'featured_14_kobo', s.featured_14_kobo,
        'pro_kobo', s.pro_kobo,
        'pro_annual_kobo', s.pro_annual_kobo,
        'top_ad_kobo', s.top_ad_kobo,
        'top_ad_days', s.top_ad_days,
        'pack_size', s.pack_size,
        'pack_kobo', s.pack_kobo,
        'banner_kobo', s.banner_kobo,
        'bank_name', s.bank_name,
        'bank_account_number', s.bank_account_number,
        'bank_account_name', s.bank_account_name,
        'updated_at', s.updated_at
      )
      from public.premium_settings s where s.id = 1)
  end;
$$;

drop function if exists public.admin_set_premium_settings(
  integer, integer, integer, integer, integer, text, text, text);

create function public.admin_set_premium_settings(
  p_free_allowance integer default null,
  p_featured_kobo integer default null,      -- Featured Ad, 30-day tier
  p_pro_kobo integer default null,           -- Pro seller, monthly
  p_pack_size integer default null,
  p_pack_kobo integer default null,
  p_bank_name text default null,
  p_bank_account_number text default null,
  p_bank_account_name text default null,
  p_featured_7_kobo integer default null,
  p_featured_14_kobo integer default null,
  p_pro_annual_kobo integer default null,
  p_top_ad_kobo integer default null,
  p_top_ad_days integer default null,
  p_banner_kobo integer default null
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

  if p_free_allowance is not null and p_free_allowance < 0 then
    raise exception 'free_allowance must be >= 0 (0 = unlimited)';
  end if;
  if coalesce(p_featured_kobo, 0) < 0
     or coalesce(p_featured_7_kobo, 0) < 0
     or coalesce(p_featured_14_kobo, 0) < 0
     or coalesce(p_pro_kobo, 0) < 0
     or coalesce(p_pro_annual_kobo, 0) < 0
     or coalesce(p_top_ad_kobo, 0) < 0
     or coalesce(p_banner_kobo, 0) < 0
     or coalesce(p_pack_kobo, 0) < 0 then
    raise exception 'Prices must be >= 0';
  end if;
  if p_top_ad_days is not null and p_top_ad_days < 1 then
    raise exception 'top_ad_days must be at least 1';
  end if;
  if p_pack_size is not null and p_pack_size < 1 then
    raise exception 'pack_size must be at least 1';
  end if;
  if p_bank_account_number is not null and length(p_bank_account_number) > 30 then
    raise exception 'Account number is too long';
  end if;

  select jsonb_build_object(
           'free_allowance', s.free_allowance,
           'featured_kobo', s.featured_kobo,
           'featured_7_kobo', s.featured_7_kobo,
           'featured_14_kobo', s.featured_14_kobo,
           'pro_kobo', s.pro_kobo,
           'pro_annual_kobo', s.pro_annual_kobo,
           'top_ad_kobo', s.top_ad_kobo,
           'top_ad_days', s.top_ad_days,
           'pack_size', s.pack_size,
           'pack_kobo', s.pack_kobo,
           'banner_kobo', s.banner_kobo,
           'bank_name', s.bank_name,
           'bank_account_number', s.bank_account_number,
           'bank_account_name', s.bank_account_name
         )
    into v_prev
    from public.premium_settings s where s.id = 1;

  update public.premium_settings
     set free_allowance = coalesce(p_free_allowance, free_allowance),
         featured_kobo = coalesce(p_featured_kobo, featured_kobo),
         featured_7_kobo = coalesce(p_featured_7_kobo, featured_7_kobo),
         featured_14_kobo = coalesce(p_featured_14_kobo, featured_14_kobo),
         pro_kobo = coalesce(p_pro_kobo, pro_kobo),
         pro_annual_kobo = coalesce(p_pro_annual_kobo, pro_annual_kobo),
         top_ad_kobo = coalesce(p_top_ad_kobo, top_ad_kobo),
         top_ad_days = coalesce(p_top_ad_days, top_ad_days),
         pack_size = coalesce(p_pack_size, pack_size),
         pack_kobo = coalesce(p_pack_kobo, pack_kobo),
         banner_kobo = coalesce(p_banner_kobo, banner_kobo),
         bank_name = case when p_bank_name is null then bank_name
                          else nullif(trim(p_bank_name), '') end,
         bank_account_number = case when p_bank_account_number is null then bank_account_number
                                    else nullif(trim(p_bank_account_number), '') end,
         bank_account_name = case when p_bank_account_name is null then bank_account_name
                                  else nullif(trim(p_bank_account_name), '') end,
         updated_at = now(),
         updated_by = auth.uid()
   where id = 1;

  select jsonb_build_object(
           'free_allowance', s.free_allowance,
           'featured_kobo', s.featured_kobo,
           'featured_7_kobo', s.featured_7_kobo,
           'featured_14_kobo', s.featured_14_kobo,
           'pro_kobo', s.pro_kobo,
           'pro_annual_kobo', s.pro_annual_kobo,
           'top_ad_kobo', s.top_ad_kobo,
           'top_ad_days', s.top_ad_days,
           'pack_size', s.pack_size,
           'pack_kobo', s.pack_kobo,
           'banner_kobo', s.banner_kobo,
           'bank_name', s.bank_name,
           'bank_account_number', s.bank_account_number,
           'bank_account_name', s.bank_account_name,
           'updated_at', s.updated_at
         )
    into v_next
    from public.premium_settings s where s.id = 1;

  insert into public.admin_audit_logs
    (actor_id, action, target_type, target_id, details)
  values
    (auth.uid(), 'settings.premium', 'settings', 'premium',
     jsonb_build_object('from', v_prev, 'to', v_next));

  return v_next;
end;
$$;
