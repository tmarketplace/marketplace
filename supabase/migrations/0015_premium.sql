-- Promote 2: premium & payments — one shared payment core, four products
-- Run this in the Supabase SQL Editor (Dashboard → SQL Editor → New query → Run)
-- Requires 0001 (listings), 0010 (admin foundation), 0012 (catalog).
-- Same content as RUN-THIS-IN-SUPABASE-8.sql on the Desktop.
--
-- The four thin products sitting on the shared core:
--   1. featured/pinned ads  -> entitlements kind='featured_ad' + listings.featured_until
--   2. per-category fees    -> categories.post_fee_kobo, claimed by the post trigger
--   3. Pro seller badge     -> entitlements kind='pro_seller' (30 days, stacks)
--   4. ad allowance         -> premium_settings.free_allowance (0 = unlimited)
--                                 + paid top-up packs (kind='ad_allowance')
--
-- LAUNCH-FREE STATE: every price is ₦0 and the allowance is unlimited.
-- create_payment_order() grants straight away when the price is 0, so the
-- site is fully functional without a Paystack account. Raise a price later
-- from /admin and checkout starts mattering.
--
-- Paystack flow (B2): create_payment_order() -> Paystack checkout ->
-- user returns to /api/paystack/callback -> server verifies with Paystack's
-- verify API -> settle_payment_order() (service role) marks the order paid
-- and grants the entitlement. Verified on the return callback, so no
-- webhook is needed for previews.
--
-- Admin fallback: admin_grant_entitlement() writes the exact same rows the
-- payment path writes, audit-logged (payments.manage permission: owner +
-- finance staff).

-- ============================================================
-- 1. PRICING SETTINGS — single-row table, prices are public
--    (they are shown on the site), writes only through the RPCs.
--    free_allowance: 0 = UNLIMITED (launch default), N = max live ads.
--    "Live" = status active or pending; selling/hiding an ad frees a slot.
-- ============================================================
create table if not exists public.premium_settings (
  id smallint primary key default 1 check (id = 1),
  free_allowance integer not null default 0 check (free_allowance >= 0),
  featured_kobo integer not null default 0 check (featured_kobo >= 0),
  pro_kobo integer not null default 0 check (pro_kobo >= 0),
  pack_size integer not null default 10 check (pack_size > 0),
  pack_kobo integer not null default 0 check (pack_kobo >= 0),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

alter table public.premium_settings enable row level security;

insert into public.premium_settings (id)
values (1)
on conflict (id) do nothing;

-- Prices are public information (the post form and pricing page show them).
drop policy if exists "Anyone can read pricing" on public.premium_settings;
create policy "Anyone can read pricing"
  on public.premium_settings for select
  using (true);

-- Per-category posting fee (0 = free to post, the launch default).
alter table public.categories
  add column if not exists post_fee_kobo integer not null default 0;

-- ============================================================
-- 2. PAYMENTS — the shared core. One row per checkout attempt.
--    Users read their own (staff with payments.view read all);
--    rows are only ever written by security-definer functions.
--    post_fee rows carry the category they were bought for and are
--    consumed by the posting trigger when the ad is actually inserted.
-- ============================================================
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  reference text not null unique,
  purpose text not null check (purpose in ('post_fee','featured_ad','pro_seller','ad_allowance')),
  amount_kobo integer not null default 0 check (amount_kobo >= 0),
  currency text not null default 'NGN',
  listing_id uuid references public.listings(id) on delete set null,
  category text,
  quantity integer not null default 1 check (quantity > 0),
  status text not null default 'pending' check (status in ('pending','success','failed')),
  raw jsonb,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  consumed_at timestamptz
);

create index if not exists payments_user_idx on public.payments (user_id, created_at desc);
create index if not exists payments_status_idx on public.payments (status) where status = 'pending';

alter table public.payments enable row level security;

drop policy if exists "Users can read their own payments" on public.payments;
create policy "Users can read their own payments"
  on public.payments for select
  using (auth.uid() = user_id or (select public.has_permission('payments.view')));
-- No insert/update/delete policies: only security-definer functions write.

-- ============================================================
-- 3. ENTITLEMENTS — what money (or an admin grant) bought.
--    featured_ad: scoped to a listing, expires (listings.featured_until
--                 mirrors it for cheap sorting on the public queries).
--    pro_seller:  time-based, stacked on renew (extends from the
--                 current expiry, never overlaps).
--    ad_allowance: a finite number of extra posts (the top-up pack);
--                 consumed by the posting trigger. Packs don't expire.
-- ============================================================
create table if not exists public.entitlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('featured_ad','pro_seller','ad_allowance')),
  listing_id uuid references public.listings(id) on delete cascade,
  -- >= 0: the posting trigger decrements a credit to 0 (exhausted) in
  -- place; every read filters quantity > 0 anyway.
  quantity integer not null default 1 check (quantity >= 0),
  expires_at timestamptz,
  source text not null default 'paystack' check (source in ('paystack','admin')),
  payment_id uuid references public.payments(id) on delete set null,
  created_at timestamptz not null default now(),
  -- a featured entitlement without an ad is meaningless
  check (kind <> 'featured_ad' or listing_id is not null)
);

-- Databases that already ran the first version of this file carry the
-- old ">0" constraint; relax it so credits can be consumed to zero.
alter table public.entitlements
  drop constraint if exists entitlements_quantity_check,
  add constraint entitlements_quantity_check check (quantity >= 0);

create index if not exists entitlements_user_kind_idx
  on public.entitlements (user_id, kind);

alter table public.entitlements enable row level security;

drop policy if exists "Users can read their own entitlements" on public.entitlements;
create policy "Users can read their own entitlements"
  on public.entitlements for select
  using (auth.uid() = user_id or (select public.has_permission('users.view')));
-- No write policies: only security-definer functions grant or consume.

-- Featured marker on the ad itself so /listings can sort without joins.
alter table public.listings add column if not exists featured_until timestamptz;
create index if not exists listings_featured_idx
  on public.listings (featured_until desc)
  where featured_until is not null;

-- ============================================================
-- 4. PERMISSION — payments.manage (owner gets everything for free;
--    seeded to the finance role: "payments, transactions, refunds").
-- ============================================================
insert into public.admin_permissions (permission, description)
values ('payments.manage', 'Grant, adjust and reverse payments and entitlements')
on conflict (permission) do nothing;

insert into public.admin_role_permissions (role, permission)
values ('finance', 'payments.manage')
on conflict (role, permission) do nothing;

-- ============================================================
-- 5. GRANT CORE — apply_entitlement_grant().
--    The single place entitlements come into existence, shared by
--    create_payment_order(), settle_payment_order() and
--    admin_grant_entitlement() — all three are security-definer
--    functions doing their own authentication/permission checks
--    BEFORE calling in. EXECUTE is revoked from the API roles so
--    nobody can call the core directly and grant themselves things;
--    the SQL editor (postgres, the function owner) still can.
-- ============================================================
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
  if p_kind is null or p_kind not in ('featured_ad','pro_seller','ad_allowance') then
    raise exception 'Unknown entitlement kind';
  end if;
  if not exists (select 1 from auth.users where id = p_user_id) then
    raise exception 'User not found';
  end if;

  if p_kind = 'featured_ad' then
    if p_listing_id is null then
      raise exception 'Choose an ad to feature';
    end if;
    if not exists (
      select 1 from public.listings where id = p_listing_id and user_id = p_user_id
    ) then
      raise exception 'That ad does not belong to this user';
    end if;
    -- Stack from the current feature end: buying twice extends, never overlaps.
    v_base := greatest(now(), coalesce(
      (select max(expires_at) from public.entitlements
        where kind = 'featured_ad' and listing_id = p_listing_id
          and expires_at > now()), now()));
    insert into public.entitlements
      (user_id, kind, listing_id, quantity, expires_at, source, payment_id)
    values
      (p_user_id, 'featured_ad', p_listing_id, 1,
       v_base + v_days * interval '1 day', p_source, p_payment_id)
    returning id into v_id;
    update public.listings
       set featured_until = v_base + v_days * interval '1 day'
     where id = p_listing_id;

  elsif p_kind = 'pro_seller' then
    -- Same stacking rule for the Pro badge.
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

-- Lock the core away from the API: only the three security-definer
-- callers above (running as the function owner) may execute it.
revoke execute on function public.apply_entitlement_grant(
  uuid, text, integer, integer, uuid, text, uuid
) from public, anon, authenticated, service_role;

-- ============================================================
-- 6. ORDER CREATION — create_payment_order().
--    The price is always read from the settings tables server-side;
--    the client never sends an amount. Amount 0 (the launch state)
--    grants immediately and skips checkout entirely.
-- ============================================================
create or replace function public.create_payment_order(
  p_purpose text,
  p_listing_id uuid default null,
  p_category text default null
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
  v_reference text;
  v_order_id uuid;
begin
  if v_user is null then
    raise exception 'Sign in first';
  end if;
  if p_purpose is null
     or p_purpose not in ('post_fee','featured_ad','pro_seller','ad_allowance') then
    raise exception 'Unknown payment purpose';
  end if;

  if p_purpose = 'featured_ad' then
    if p_listing_id is null then
      raise exception 'Choose an ad to feature';
    end if;
    if not exists (
      select 1 from public.listings where id = p_listing_id and user_id = v_user
    ) then
      raise exception 'That ad is not yours';
    end if;
    v_amount := coalesce((select featured_kobo from public.premium_settings where id = 1), 0);

  elsif p_purpose = 'pro_seller' then
    v_amount := coalesce((select pro_kobo from public.premium_settings where id = 1), 0);

  elsif p_purpose = 'ad_allowance' then
    v_amount := coalesce((select pack_kobo from public.premium_settings where id = 1), 0);
    v_quantity := coalesce((select pack_size from public.premium_settings where id = 1), 1);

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
    (user_id, reference, purpose, amount_kobo, listing_id, category, quantity)
  values
    (v_user, v_reference, p_purpose, v_amount, p_listing_id, p_category, v_quantity)
  returning id into v_order_id;

  if v_amount = 0 then
    -- Launch-free state: nothing to pay, grant now (still recorded as a
    -- 0-kobo successful payment so the finance view shows every grant).
    update public.payments
       set status = 'success', paid_at = now()
     where id = v_order_id;
    if p_purpose <> 'post_fee' then
      perform public.apply_entitlement_grant(
        v_user, p_purpose,
        case when p_purpose in ('featured_ad','pro_seller') then 30 else null end,
        v_quantity, p_listing_id, 'paystack', v_order_id);
    end if;
    return jsonb_build_object(
      'status', 'granted', 'reference', v_reference,
      'purpose', p_purpose, 'amount_kobo', 0);
  end if;

  return jsonb_build_object(
    'status', 'pending', 'reference', v_reference,
    'purpose', p_purpose, 'amount_kobo', v_amount, 'currency', 'NGN');
end;
$$;

-- ============================================================
-- 7. SETTLEMENT — settle_payment_order().
--    Called by the server route AFTER Paystack's verify API confirms
--    the money (or by staff marking a manual bank transfer). Amounts
--    must match or the order fails. Idempotent: settling twice is safe.
--    Callable by: SQL editor, the service role, payments.manage.
-- ============================================================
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
  if v_payment.purpose <> 'post_fee' then
    if v_payment.purpose = 'featured_ad' and v_payment.listing_id is null then
      -- The ad was deleted while checkout was open: keep the money on the
      -- record, grant nothing (admin can refund via payments.refund).
      return jsonb_build_object(
        'reference', p_reference, 'status', 'success',
        'granted', false, 'note', 'listing no longer exists');
    end if;
    perform public.apply_entitlement_grant(
      v_payment.user_id,
      v_payment.purpose,
      case when v_payment.purpose in ('featured_ad','pro_seller') then 30 else null end,
      v_payment.quantity,
      v_payment.listing_id,
      'paystack',
      v_payment.id);
  end if;

  return jsonb_build_object(
    'reference', p_reference, 'status', 'success',
    'purpose', v_payment.purpose, 'granted', v_payment.purpose <> 'post_fee');
end;
$$;

-- ============================================================
-- 8. ADMIN GRANT / REVOKE — admin_grant_entitlement().
--    The fallback when Paystack is unavailable (or for comps and
--    support make-goods). Writes the same entitlement rows, audit-logged.
--    featured_ad with p_days <= 0 REVOKES the feature instead.
-- ============================================================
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
  if p_kind is null or p_kind not in ('featured_ad','pro_seller','ad_allowance') then
    raise exception 'Unknown entitlement kind';
  end if;

  if p_kind = 'featured_ad' and coalesce(p_days, 0) <= 0 then
    -- Revocation path: unfeature the ad.
    if p_listing_id is null then
      raise exception 'Choose an ad to unfeature';
    end if;
    if not exists (select 1 from public.listings where id = p_listing_id) then
      raise exception 'Ad not found';
    end if;
    delete from public.entitlements
     where kind = 'featured_ad' and listing_id = p_listing_id
       and expires_at > now();
    update public.listings set featured_until = null where id = p_listing_id;
    insert into public.admin_audit_logs
      (actor_id, action, target_type, target_id, details)
    values
      (auth.uid(), 'payment.unfeature', 'listing', p_listing_id::text,
       jsonb_build_object('user_id', p_user_id));
    return jsonb_build_object('kind', 'featured_ad', 'revoked', true);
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

-- ============================================================
-- 9. PRICING SETTINGS RPCs (settings.manage, audit-logged).
-- ============================================================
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
        'pro_kobo', s.pro_kobo,
        'pack_size', s.pack_size,
        'pack_kobo', s.pack_kobo,
        'updated_at', s.updated_at
      )
      from public.premium_settings s where s.id = 1)
  end;
$$;

create or replace function public.admin_set_premium_settings(
  p_free_allowance integer default null,
  p_featured_kobo integer default null,
  p_pro_kobo integer default null,
  p_pack_size integer default null,
  p_pack_kobo integer default null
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
     or coalesce(p_pro_kobo, 0) < 0
     or coalesce(p_pack_kobo, 0) < 0 then
    raise exception 'Prices must be >= 0';
  end if;
  if p_pack_size is not null and p_pack_size < 1 then
    raise exception 'pack_size must be at least 1';
  end if;

  select jsonb_build_object(
           'free_allowance', s.free_allowance,
           'featured_kobo', s.featured_kobo,
           'pro_kobo', s.pro_kobo,
           'pack_size', s.pack_size,
           'pack_kobo', s.pack_kobo
         )
    into v_prev
    from public.premium_settings s where s.id = 1;

  update public.premium_settings
     set free_allowance = coalesce(p_free_allowance, free_allowance),
         featured_kobo = coalesce(p_featured_kobo, featured_kobo),
         pro_kobo = coalesce(p_pro_kobo, pro_kobo),
         pack_size = coalesce(p_pack_size, pack_size),
         pack_kobo = coalesce(p_pack_kobo, pack_kobo),
         updated_at = now(),
         updated_by = auth.uid()
   where id = 1;

  select jsonb_build_object(
           'free_allowance', s.free_allowance,
           'featured_kobo', s.featured_kobo,
           'pro_kobo', s.pro_kobo,
           'pack_size', s.pack_size,
           'pack_kobo', s.pack_kobo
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

-- ============================================================
-- 10. POSTING GATE — enforce_post_limits() BEFORE INSERT on listings.
--     Order of checks:
--       a) staff bypass (is_admin)
--       b) a free slot, when the category charges nothing
--       c) money: a top-up pack credit covers any post,
--          else a paid posting fee for this category
--       d) otherwise raise (allowance exhausted / fee unpaid)
--     At launch (fee 0, allowance 0) every post takes path (b),
--     so nothing changes for existing behaviour.
-- ============================================================
create or replace function public.enforce_post_limits()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_fee integer := 0;
  v_allowance integer := 0;
  v_used integer := 0;
  v_claims integer := 0;
begin
  if public.is_admin() then
    return new;
  end if;

  if new.category is not null then
    v_fee := coalesce(
      (select post_fee_kobo from public.categories where name = new.category), 0);
  end if;

  v_allowance := coalesce(
    (select free_allowance from public.premium_settings where id = 1), 0);

  if v_allowance > 0 then
    select count(*) into v_used
      from public.listings
     where user_id = new.user_id
       and status in ('active','pending');
  end if;

  -- (b) Free slot: only possible when this category charges nothing.
  if v_fee = 0 and (v_allowance = 0 or v_used < v_allowance) then
    return new;
  end if;

  -- (c) Money: a bought post-credit pack works for any category...
  with claimed as (
    update public.entitlements e
       set quantity = e.quantity - 1
     where e.id = (
       select id from public.entitlements
        where user_id = new.user_id
          and kind = 'ad_allowance'
          and quantity > 0
          and (expires_at is null or expires_at > now())
        order by created_at
        limit 1
     )
    returning e.id
  )
  select count(*) into v_claims from claimed;

  if v_claims > 0 then
    return new;
  end if;

  -- ...or, for a paid category, an already-paid posting fee for it.
  if v_fee > 0 then
    with claimed as (
      update public.payments p
         set consumed_at = now()
       where p.id = (
         select id from public.payments
          where user_id = new.user_id
            and purpose = 'post_fee'
            and status = 'success'
            and consumed_at is null
            and (category is null or category = new.category)
          order by created_at
          limit 1
       )
      returning p.id
    )
    select count(*) into v_claims from claimed;

    if v_claims > 0 then
      return new;
    end if;

    raise exception 'This category charges ₦% per ad — pay the posting fee first',
      round(v_fee / 100.0)::text;
  end if;

  raise exception
    'You already have % live ads (the free plan allows %) — buy a post pack to post more',
    v_used, v_allowance;
end;
$$;

drop trigger if exists enforce_post_limits on public.listings;
create trigger enforce_post_limits
  before insert on public.listings
  for each row
  execute function public.enforce_post_limits();

-- ============================================================
-- 11. POSTING STATE — my_posting_state().
--     One call for the post form: fee, allowance, live ads, credits
--     and whether the seller can post right now or must pay first.
-- ============================================================
create or replace function public.my_posting_state(p_category text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_fee integer := 0;
  v_allowance integer;
  v_used integer;
  v_credits integer;
  v_paid_fee boolean;
  v_can boolean;
begin
  if v_user is null then
    raise exception 'Sign in first';
  end if;

  if p_category is not null and p_category <> '' then
    v_fee := coalesce(
      (select post_fee_kobo from public.categories where name = p_category), 0);
  end if;

  v_allowance := coalesce(
    (select free_allowance from public.premium_settings where id = 1), 0);

  select count(*) into v_used
    from public.listings
   where user_id = v_user and status in ('active','pending');

  select coalesce(sum(quantity), 0) into v_credits
    from public.entitlements
   where user_id = v_user
     and kind = 'ad_allowance'
     and (expires_at is null or expires_at > now());

  v_paid_fee := exists (
    select 1 from public.payments
     where user_id = v_user
       and purpose = 'post_fee'
       and status = 'success'
       and consumed_at is null
       and (category is null or category = p_category)
  );

  v_can := (v_fee = 0 and (v_allowance = 0 or v_used < v_allowance))
        or v_credits > 0
        or (v_fee > 0 and v_paid_fee);

  return jsonb_build_object(
    'fee_kobo', v_fee,
    'allowance', v_allowance,
    'used', v_used,
    'credits', v_credits,
    'paid_fee_waiting', v_paid_fee,
    'can_post', v_can,
    'requires_payment', not v_can
  );
end;
$$;

-- ============================================================
-- 12. PUBLIC PRO BADGE CHECK — is_pro_seller().
--     The badge must show on public pages (listings, seller profile)
--     without exposing anyone's entitlement rows through RLS.
-- ============================================================
create or replace function public.is_pro_seller(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.entitlements
     where user_id = p_user_id
       and kind = 'pro_seller'
       and expires_at > now()
  );
$$;

grant execute on function public.is_pro_seller(uuid) to public;
