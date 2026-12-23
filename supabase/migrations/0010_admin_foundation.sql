-- Phase 1: admin foundation — staff roles, granular permissions, audit logs
-- Run this in the Supabase SQL Editor (Dashboard → SQL Editor → New query → Run)
-- Same content as RUN-THIS-IN-SUPABASE-3.sql on the Desktop.

-- ============================================================
-- 1. STAFF ROLES, PERMISSIONS, MAPPINGS
--    Roles: owner → administrator → moderator → support → finance
--    Permissions are individual keys (users.suspend, ads.approve, ...)
--    so staff can get exactly the access their job needs.
-- ============================================================
create table if not exists public.admin_roles (
  name text primary key,
  description text not null default ''
);

create table if not exists public.admin_permissions (
  permission text primary key,
  description text not null default ''
);

create table if not exists public.admin_role_permissions (
  role text not null references public.admin_roles(name) on delete cascade,
  permission text not null references public.admin_permissions(permission) on delete cascade,
  primary key (role, permission)
);

-- Hidden from the API: without RLS these would be writable by anyone with
-- the publishable key (e.g. granting a role extra permissions). Only the
-- security-definer functions below read them.
alter table public.admin_roles enable row level security;
alter table public.admin_permissions enable row level security;
alter table public.admin_role_permissions enable row level security;

insert into public.admin_roles (name, description) values
  ('owner', 'You. Full control including staff, security and finance settings.'),
  ('administrator', 'General marketplace management: users, ads, reports, settings.'),
  ('moderator', 'Advert approvals, removals and reports.'),
  ('support', 'Customer complaints, account assistance, report triage.'),
  ('finance', 'Payments, transactions, refunds and revenue reports.')
on conflict (name) do nothing;

insert into public.admin_permissions (permission, description) values
  ('users.view', 'See user accounts and activity'),
  ('users.suspend', 'Suspend, ban and restore accounts'),
  ('users.verify', 'Approve identity or business verification'),
  ('ads.view', 'See every advertisement'),
  ('ads.approve', 'Approve advertisements'),
  ('ads.reject', 'Reject advertisements'),
  ('ads.feature', 'Feature and unfeature advertisements'),
  ('ads.delete', 'Permanently delete advertisements'),
  ('reports.view', 'Read reports and complaints'),
  ('reports.resolve', 'Resolve, dismiss and act on reports'),
  ('payments.view', 'See payments and revenue'),
  ('payments.refund', 'Issue refunds'),
  ('banners.manage', 'Create and manage banner campaigns'),
  ('settings.manage', 'Change website settings'),
  ('staff.manage', 'Add, change and remove staff accounts'),
  ('security.manage', 'Security and login settings'),
  ('audit.view', 'Read the admin audit log')
on conflict (permission) do nothing;

insert into public.admin_role_permissions (role, permission) values
  -- administrator: everything except staff, security and money
  ('administrator', 'users.view'),
  ('administrator', 'users.suspend'),
  ('administrator', 'users.verify'),
  ('administrator', 'ads.view'),
  ('administrator', 'ads.approve'),
  ('administrator', 'ads.reject'),
  ('administrator', 'ads.feature'),
  ('administrator', 'ads.delete'),
  ('administrator', 'reports.view'),
  ('administrator', 'reports.resolve'),
  ('administrator', 'settings.manage'),
  ('administrator', 'audit.view'),
  -- moderator: reviewing ads and complaints
  ('moderator', 'ads.view'),
  ('moderator', 'ads.approve'),
  ('moderator', 'ads.reject'),
  ('moderator', 'reports.view'),
  ('moderator', 'reports.resolve'),
  -- support: helping customers
  ('support', 'users.view'),
  ('support', 'ads.view'),
  ('support', 'reports.view'),
  ('support', 'reports.resolve'),
  -- finance: money only
  ('finance', 'payments.view'),
  ('finance', 'payments.refund')
on conflict (role, permission) do nothing;

-- The owner role needs no rows: has_permission() grants owners everything.

-- ============================================================
-- 2. STAFF TABLE (hidden from the API — no RLS policies on purpose)
-- ============================================================
create table if not exists public.admin_staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','administrator','moderator','support','finance')),
  status text not null default 'active' check (status in ('active','suspended')),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null
);

alter table public.admin_staff enable row level security;
-- No policies: only the security-definer functions below can read or write it.

-- Carry today's admins over as owners (in production that's just you).
insert into public.admin_staff (user_id, role, status)
select user_id, 'owner', 'active' from public.admin_users
on conflict (user_id) do nothing;

-- ============================================================
-- 3. PERMISSION CHECK (the single source of truth for access)
--    - legacy members of admin_users keep full access (transition)
--    - owners get everything
--    - everyone else gets exactly their role's permissions
-- ============================================================
create or replace function public.has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when exists (select 1 from public.admin_users where user_id = auth.uid()) then true
    when not exists (
      select 1 from public.admin_staff
      where user_id = auth.uid() and status = 'active'
    ) then false
    when (select role from public.admin_staff where user_id = auth.uid()) = 'owner'
      then true
    else exists (
      select 1
      from public.admin_role_permissions rp
      join public.admin_staff s on s.role = rp.role
      where s.user_id = auth.uid()
        and s.status = 'active'
        and rp.permission = p_permission
    )
  end;
$$;

-- ============================================================
-- 4. is_admin() NOW MEANS "ACTIVE STAFF" (keeps every existing
--    RLS policy and function working; legacy admin_users still count)
-- ============================================================
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.admin_users where user_id = auth.uid()
  ) or exists (
    select 1 from public.admin_staff
    where user_id = auth.uid() and status = 'active'
  );
$$;

-- ============================================================
-- 5. admin_me(): one call gives the UI the caller's role + permissions
--    Returns null for non-admins (so the UI can show the denied screen).
-- ============================================================
create or replace function public.admin_me()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when not public.is_admin() then null else jsonb_build_object(
    'role', coalesce(
      (select role from public.admin_staff
       where user_id = auth.uid() and status = 'active'),
      'legacy_admin'),
    'permissions', case
      when exists (select 1 from public.admin_users where user_id = auth.uid())
        or (select role from public.admin_staff where user_id = auth.uid()) = 'owner'
      then coalesce((select jsonb_agg(permission order by permission)
                     from public.admin_permissions), '[]'::jsonb)
      else coalesce((
        select jsonb_agg(rp.permission order by rp.permission)
        from public.admin_role_permissions rp
        join public.admin_staff s on s.role = rp.role
        where s.user_id = auth.uid() and s.status = 'active'
      ), '[]'::jsonb)
    end
  ) end;
$$;

-- ============================================================
-- 6. AUDIT LOG (hidden table + write function + viewer)
--    Every important admin action is recorded with who and when.
-- ============================================================
create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  target_type text not null,
  target_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.admin_audit_logs enable row level security;
-- No policies: only security-definer functions can read or write it.

create index if not exists admin_audit_logs_created_idx
  on public.admin_audit_logs (created_at desc);
create index if not exists admin_audit_logs_actor_idx
  on public.admin_audit_logs (actor_id, created_at desc);
create index if not exists admin_audit_logs_target_idx
  on public.admin_audit_logs (target_type, target_id);

create or replace function public.log_admin_action(
  p_action text,
  p_target_type text,
  p_target_id text default null,
  p_details jsonb default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Not authorized';
  end if;
  insert into public.admin_audit_logs (actor_id, action, target_type, target_id, details)
  values (auth.uid(), p_action, p_target_type, p_target_id, coalesce(p_details, '{}'::jsonb));
end;
$$;

create or replace function public.admin_audit_log(p_limit integer default 200)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when not public.has_permission('audit.view') then '[]'::jsonb else
    coalesce(jsonb_agg(l order by l.created_at desc), '[]'::jsonb)
  end
  from (
    select a.id, a.actor_id, a.action, a.target_type, a.target_id,
           a.details, a.created_at, u.email as actor_email
    from public.admin_audit_logs a
    left join auth.users u on u.id = a.actor_id
    order by a.created_at desc
    limit least(coalesce(p_limit, 200), 500)
  ) l;
$$;

-- ============================================================
-- 7. AUDIT THE AD ACTIONS THEMSELVES (approve / reject / hide /
--    restore / delete) with a trigger — can't be skipped by
--    bypassing the UI. Only actions by admins are recorded;
--    ordinary sellers editing their own ads are not logged.
-- ============================================================
create or replace function public.audit_listing_changes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    return null;
  end if;

  if tg_op = 'DELETE' then
    insert into public.admin_audit_logs (actor_id, action, target_type, target_id, details)
    values (auth.uid(), 'listing.delete', 'listing', old.id::text,
            jsonb_build_object('title', old.title, 'status', old.status));
  elsif new.status is distinct from old.status then
    insert into public.admin_audit_logs (actor_id, action, target_type, target_id, details)
    values (auth.uid(), 'listing.status', 'listing', new.id::text,
            jsonb_build_object('title', new.title, 'from', old.status, 'to', new.status));
  end if;

  return null;
end;
$$;

drop trigger if exists audit_listing_changes on public.listings;
create trigger audit_listing_changes
  after update or delete on public.listings
  for each row execute function public.audit_listing_changes();

-- ============================================================
-- 8. OWNER PROTECTION — only the owner may manage staff, nobody
--    may change their own staff record, and the last active owner
--    can never be demoted or removed. Runs even on direct writes.
--    (auth.uid() is null only from the SQL editor or the service
--    role key — trusted server-side paths — so those still work.)
-- ============================================================
create or replace function public.protect_admin_staff()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  owners int;
begin
  -- old/new are only assigned for the operations they belong to, so each
  -- branch touches exactly the record that exists.
  if tg_op = 'DELETE' then
    if actor is null then
      return old; -- SQL editor / service role: trusted server-side paths
    end if;
    if not exists (
      select 1 from public.admin_staff
      where user_id = actor and role = 'owner' and status = 'active'
    ) then
      raise exception 'Only the owner can manage staff accounts';
    end if;
    if old.user_id = actor then
      raise exception 'You cannot change your own staff record';
    end if;
    if old.role = 'owner' and old.status = 'active' then
      owners := (select count(*) from public.admin_staff
                 where role = 'owner' and status = 'active');
      if owners <= 1 then
        raise exception 'Cannot demote or remove the last owner';
      end if;
    end if;
    return old;
  end if;

  -- INSERT or UPDATE: new is always assigned.
  if actor is null then
    return new; -- SQL editor / service role: trusted server-side paths
  end if;

  if not exists (
    select 1 from public.admin_staff
    where user_id = actor and role = 'owner' and status = 'active'
  ) then
    raise exception 'Only the owner can manage staff accounts';
  end if;

  if tg_op = 'UPDATE' then
    if old.user_id = actor then
      raise exception 'You cannot change your own staff record';
    end if;
    if old.role = 'owner' and old.status = 'active'
       and not (new.role = 'owner' and new.status = 'active') then
      owners := (select count(*) from public.admin_staff
                 where role = 'owner' and status = 'active');
      if owners <= 1 then
        raise exception 'Cannot demote or remove the last owner';
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists protect_admin_staff on public.admin_staff;
create trigger protect_admin_staff
  before insert or update or delete on public.admin_staff
  for each row execute function public.protect_admin_staff();

-- ============================================================
-- 9. STAFF MANAGEMENT RPCs (owner-only, all audited)
-- ============================================================
create or replace function public.admin_list_staff()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when not public.has_permission('staff.manage') then '[]'::jsonb else
    coalesce(jsonb_agg(s order by (s.role = 'owner') desc, s.created_at), '[]'::jsonb)
  end
  from (
    select st.user_id, st.role, st.status, st.created_at,
           u.email, p.full_name
    from public.admin_staff st
    left join auth.users u on u.id = st.user_id
    left join public.profiles p on p.id = st.user_id
    order by (st.role = 'owner') desc, st.created_at
  ) s;
$$;

create or replace function public.admin_add_staff(p_email text, p_role text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid;
  v_name text;
begin
  if not public.has_permission('staff.manage') then
    raise exception 'Only the owner can add staff';
  end if;

  if p_role not in ('administrator','moderator','support','finance') then
    raise exception 'Invalid role';
  end if;

  select u.id, pr.full_name into v_uid, v_name
  from auth.users u
  left join public.profiles pr on pr.id = u.id
  where lower(u.email) = lower(trim(p_email))
  limit 1;

  if v_uid is null then
    raise exception 'No account found with that email';
  end if;

  insert into public.admin_staff (user_id, role, status, created_by)
  values (v_uid, p_role, 'active', auth.uid())
  on conflict (user_id) do update
    set role = excluded.role, status = 'active';

  insert into public.admin_audit_logs (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'staff.add', 'user', v_uid::text,
          jsonb_build_object('email', p_email, 'role', p_role));

  return jsonb_build_object(
    'user_id', v_uid, 'role', p_role, 'status', 'active',
    'email', p_email, 'full_name', v_name
  );
end;
$$;

create or replace function public.admin_set_staff(
  p_user_id uuid, p_role text, p_status text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_permission('staff.manage') then
    raise exception 'Only the owner can change staff accounts';
  end if;

  if p_user_id = auth.uid() then
    raise exception 'You cannot change your own staff record';
  end if;

  if p_role not in ('owner','administrator','moderator','support','finance')
     or p_status not in ('active','suspended') then
    raise exception 'Invalid role or status';
  end if;

  if not exists (select 1 from public.admin_staff where user_id = p_user_id) then
    raise exception 'That account is not staff';
  end if;

  update public.admin_staff
  set role = p_role, status = p_status
  where user_id = p_user_id;

  insert into public.admin_audit_logs (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'staff.set', 'user', p_user_id::text,
          jsonb_build_object('role', p_role, 'status', p_status));

  return jsonb_build_object('user_id', p_user_id, 'role', p_role, 'status', p_status);
end;
$$;

create or replace function public.admin_remove_staff(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
begin
  if not public.has_permission('staff.manage') then
    raise exception 'Only the owner can remove staff accounts';
  end if;

  if p_user_id = auth.uid() then
    raise exception 'You cannot change your own staff record';
  end if;

  select role into v_role from public.admin_staff where user_id = p_user_id;
  if v_role is null then
    raise exception 'That account is not staff';
  end if;

  delete from public.admin_staff where user_id = p_user_id;

  insert into public.admin_audit_logs (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'staff.remove', 'user', p_user_id::text,
          jsonb_build_object('role', v_role));
end;
$$;

-- Let PostgREST pick up the new functions and tables immediately
notify pgrst, 'reload schema';

-- ============================================================
-- 10. VERIFY — your row should appear here as owner:
--     select * from public.admin_staff;
-- ============================================================
