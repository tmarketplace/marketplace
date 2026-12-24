-- Phase 2: marketplace administration — user management, verification,
-- suspension enforcement, and granular ad permissions enforced in the DB.
-- Run this in the Supabase SQL Editor (Dashboard → SQL Editor → New query → Run)
-- Requires 0010_admin_foundation.sql to have been run first.
-- Same content as RUN-THIS-IN-SUPABASE-4.sql on the Desktop.

-- ============================================================
-- 1. USER MODERATION STATUS (hidden from the API — no RLS policies)
--    active    = normal account
--    suspended = cannot post ads, edit ads, message or report
--    banned    = same lockout, kept distinct for display and audit
-- ============================================================
create table if not exists public.user_moderation (
  user_id uuid primary key references auth.users(id) on delete cascade,
  status text not null default 'active'
    check (status in ('active','suspended','banned')),
  reason text,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

alter table public.user_moderation enable row level security;
-- No policies: only the security-definer functions below can read or write it.

-- ============================================================
-- 2. VERIFIED BADGE ON PROFILES
--    Visible to the public via the existing "viewable by everyone"
--    policy — but nobody may grant it to themselves: a trigger
--    requires the users.verify permission on every change.
-- ============================================================
alter table public.profiles
  add column if not exists verified boolean not null default false;

create or replace function public.protect_profile_verification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if new.verified and not public.has_permission('users.verify') then
      raise exception 'Not authorized to grant verification';
    end if;
  elsif new.verified is distinct from old.verified then
    if not public.has_permission('users.verify') then
      raise exception 'Not authorized to change verification';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_profile_verification on public.profiles;
create trigger protect_profile_verification
  before insert or update on public.profiles
  for each row execute function public.protect_profile_verification();

-- ============================================================
-- 3. SUSPENSION ENFORCEMENT
--    A suspended account is locked out of every action that could
--    harm the marketplace. Staff keep management access to the
--    suspended account's existing ads.
-- ============================================================
create or replace function public.is_suspended(p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.user_moderation
    where user_id = p_user_id
      and status in ('suspended','banned')
  );
$$;

-- Suspended sellers cannot create or edit ads.
create or replace function public.block_suspended_ads()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or public.is_admin() then
    return new; -- trusted server-side paths; staff manage these ads
  end if;
  if tg_op = 'INSERT' and public.is_suspended(new.user_id) then
    raise exception 'Your account is suspended — you cannot post ads';
  end if;
  if tg_op = 'UPDATE' and public.is_suspended(old.user_id) then
    raise exception 'Your account is suspended — you cannot edit ads';
  end if;
  return new;
end;
$$;

drop trigger if exists block_suspended_ads on public.listings;
create trigger block_suspended_ads
  before insert or update on public.listings
  for each row execute function public.block_suspended_ads();

-- Suspended users cannot file reports, start chats or send messages.
create or replace function public.block_suspended_actor()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and public.is_suspended(auth.uid()) then
    raise exception 'Your account is suspended — this action is not allowed';
  end if;
  return new;
end;
$$;

drop trigger if exists block_suspended_reports on public.reports;
create trigger block_suspended_reports
  before insert on public.reports
  for each row execute function public.block_suspended_actor();

drop trigger if exists block_suspended_conversations on public.conversations;
create trigger block_suspended_conversations
  before insert on public.conversations
  for each row execute function public.block_suspended_actor();

drop trigger if exists block_suspended_messages on public.messages;
create trigger block_suspended_messages
  before insert on public.messages
  for each row execute function public.block_suspended_actor();

-- ============================================================
-- 4. GRANULAR AD PERMISSIONS — Phase 1's promise: hiding a button
--    is not security. Any staff member acting on someone ELSE'S ad
--    must hold the exact permission, checked here in the database.
--    Owners keep full control of their own ads (moderation rules
--    still force their edits back into the review queue).
-- ============================================================
create or replace function public.enforce_listing_perms()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  needed text;
begin
  -- Trusted server-side paths, ordinary sellers (RLS already limits
  -- them to their own rows) and admins editing their OWN ad: nothing
  -- extra to check here.
  if auth.uid() is null or not public.is_admin() or old.user_id = auth.uid() then
    return new;
  end if;

  if new.status is distinct from old.status then
    needed := case new.status
      when 'active' then 'ads.approve'  -- approve / restore / mark sold
      when 'sold'   then 'ads.approve'
      else 'ads.reject'                 -- hide / reject / send back to review
    end;
    if not public.has_permission(needed) then
      raise exception 'This action requires the % permission', needed;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists enforce_listing_perms on public.listings;
create trigger enforce_listing_perms
  before update on public.listings
  for each row execute function public.enforce_listing_perms();

create or replace function public.enforce_listing_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Owners delete their own ads; everyone else needs ads.delete.
  if auth.uid() is null or old.user_id = auth.uid() then
    return old;
  end if;
  if not public.has_permission('ads.delete') then
    raise exception 'This action requires the ads.delete permission';
  end if;
  return old;
end;
$$;

drop trigger if exists enforce_listing_delete on public.listings;
create trigger enforce_listing_delete
  before delete on public.listings
  for each row execute function public.enforce_listing_delete();

-- ============================================================
-- 5. USER MANAGEMENT RPCs (permission-checked, audit-logged)
-- ============================================================
create or replace function public.admin_list_users(
  p_search text default null,
  p_limit integer default 100
)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when not public.has_permission('users.view') then '[]'::jsonb else
    coalesce(jsonb_agg(u2 order by u2.created_at desc), '[]'::jsonb)
  end
  from (
    select u.id, u.email, u.created_at, u.last_sign_in_at,
           pr.full_name,
           coalesce(pr.verified, false) as verified,
           coalesce(m.status, 'active') as status,
           m.reason as status_reason,
           s.role as staff_role,
           coalesce(lc.ads, 0) as ads,
           coalesce(rp.reports_filed, 0) as reports_filed
    from auth.users u
    left join public.profiles pr on pr.id = u.id
    left join public.user_moderation m on m.user_id = u.id
    left join public.admin_staff s
      on s.user_id = u.id and s.status = 'active'
    left join (
      select user_id, count(*) as ads from public.listings group by user_id
    ) lc on lc.user_id = u.id
    left join (
      select reporter_id, count(*) as reports_filed
      from public.reports group by reporter_id
    ) rp on rp.reporter_id = u.id
    where p_search is null
       or lower(coalesce(u.email, '')) like '%' || lower(p_search) || '%'
       or lower(coalesce(pr.full_name, '')) like '%' || lower(p_search) || '%'
       or u.id::text like '%' || p_search || '%'
    order by u.created_at desc
    limit least(coalesce(p_limit, 100), 500)
  ) u2;
$$;

create or replace function public.admin_set_user_status(
  p_user_id uuid,
  p_status text,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_action text;
begin
  if not public.has_permission('users.suspend') then
    raise exception 'Not authorized to change account status';
  end if;

  if p_status not in ('active','suspended','banned') then
    raise exception 'Invalid status';
  end if;

  if p_user_id = auth.uid() then
    raise exception 'You cannot change your own account status';
  end if;

  if p_status <> 'active' and exists (
    select 1 from public.admin_staff
    where user_id = p_user_id and role = 'owner' and status = 'active'
  ) then
    raise exception 'The owner account cannot be suspended';
  end if;

  if not exists (select 1 from auth.users where id = p_user_id) then
    raise exception 'No such account';
  end if;

  if p_status = 'active' then
    -- No row = fully active, so restore simply removes the entry.
    delete from public.user_moderation where user_id = p_user_id;
  else
    insert into public.user_moderation (user_id, status, reason, updated_by)
    values (p_user_id, p_status, p_reason, auth.uid())
    on conflict (user_id) do update
      set status = excluded.status,
          reason = excluded.reason,
          updated_at = now(),
          updated_by = excluded.updated_by;
  end if;

  v_action := case p_status
    when 'active' then 'user.restore'
    else 'user.' || p_status
  end;

  insert into public.admin_audit_logs
    (actor_id, action, target_type, target_id, details)
  values
    (auth.uid(), v_action, 'user', p_user_id::text,
     jsonb_build_object('status', p_status, 'reason', p_reason));

  return jsonb_build_object('user_id', p_user_id, 'status', p_status);
end;
$$;

create or replace function public.admin_verify_user(
  p_user_id uuid,
  p_verified boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_permission('users.verify') then
    raise exception 'Not authorized to change verification';
  end if;

  if not exists (select 1 from auth.users where id = p_user_id) then
    raise exception 'No such account';
  end if;

  insert into public.profiles (id, verified)
  values (p_user_id, p_verified)
  on conflict (id) do update
    set verified = excluded.verified;

  insert into public.admin_audit_logs
    (actor_id, action, target_type, target_id, details)
  values
    (auth.uid(),
     case when p_verified then 'user.verify' else 'user.unverify' end,
     'user', p_user_id::text, jsonb_build_object('verified', p_verified));

  return jsonb_build_object('user_id', p_user_id, 'verified', p_verified);
end;
$$;

create or replace function public.admin_user_reports(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when not public.has_permission('users.view') then '[]'::jsonb else
    coalesce(jsonb_agg(r order by r.created_at desc), '[]'::jsonb)
  end
  from (
    select rep.id, rep.reason, rep.details, rep.status, rep.created_at,
           rep.listing_id, l.title as listing_title,
           (rep.reporter_id = p_user_id) as filed_by_user,
           (rep.reported_user_id = p_user_id) as reported_the_user
    from public.reports rep
    left join public.listings l on l.id = rep.listing_id
    where rep.reporter_id = p_user_id
       or rep.reported_user_id = p_user_id
       or l.user_id = p_user_id
    order by rep.created_at desc
    limit 100
  ) r;
$$;

create index if not exists reports_reporter_idx
  on public.reports (reporter_id, created_at desc);

-- ============================================================
-- 6. TIGHTEN admin_ads(): now requires the ads.view permission
--    instead of plain is_admin() — granular permissions applied
--    to an existing Phase 1 surface, as promised.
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
  where (select public.has_permission('ads.view'));
$$;

-- Let PostgREST pick up the new functions and tables immediately
notify pgrst, 'reload schema';

-- ============================================================
-- 7. VERIFY — user_moderation should exist and be empty:
--     select * from public.user_moderation;
--     select id, verified from public.profiles limit 5;
-- ============================================================
