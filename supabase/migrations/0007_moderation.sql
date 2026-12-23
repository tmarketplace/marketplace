-- Phase 10: moderation — Tony approves every ad before it goes public
-- Run this in the Supabase SQL Editor (Dashboard → SQL Editor → New query → Run)
-- After running this file, run the "MAKE YOURSELF AN ADMIN" snippet at the bottom.

-- ============================================================
-- 1. ADMIN USERS: only these accounts may approve ads
-- ============================================================
create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.admin_users enable row level security;
-- No policies on purpose: nobody can read this table through the API.
-- Only the security-definer is_admin() function below can see it.

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.admin_users where user_id = auth.uid()
  );
$$;

-- ============================================================
-- 2. ALLOW THE 'pending' STATUS
-- ============================================================
-- Replace whatever status check constraint exists (found by content, so it
-- works even if the constraint was auto-named differently).
do $$
declare
  c text;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.listings'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%status%'
  loop
    execute format('alter table public.listings drop constraint %I', c);
  end loop;
end $$;

alter table public.listings
  add constraint listings_status_check
  check (status in ('active', 'pending', 'sold', 'removed'));

create index if not exists listings_status_created_idx
  on public.listings (status, created_at desc);

-- ============================================================
-- 3. RLS: the public sees only 'active' ads; owners see their own
--    (any status); admins see everything; chat participants keep
--    seeing the ad they're discussing (even after it sells or
--    goes back into review).
-- ============================================================
drop policy if exists "Anyone can view active listings" on public.listings;
create policy "Anyone can view active listings"
  on public.listings for select
  using (
    status = 'active'
    or auth.uid() = user_id
    or (select public.is_admin())
    or exists (
      select 1 from public.conversations c
      where c.listing_id = listings.id
        and (c.buyer_id = auth.uid() or c.seller_id = auth.uid())
    )
  );

drop policy if exists "Users can update their own listings" on public.listings;
create policy "Users can update their own listings"
  on public.listings for update
  using (auth.uid() = user_id or (select public.is_admin()));

-- ============================================================
-- 4. FORCE NON-ADMINS THROUGH REVIEW (insert + update trigger)
--    Runs even if someone calls the API directly and skips the app.
-- ============================================================
create or replace function public.moderate_listing()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  changed boolean;
begin
  -- Admins approve, reject and edit freely.
  if public.is_admin() then
    return new;
  end if;

  -- Every brand-new ad waits for review.
  if tg_op = 'INSERT' then
    new.status := 'pending';
    return new;
  end if;

  changed :=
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
    or new.bedrooms is distinct from old.bedrooms;

  -- Publishing attempts (relist, resubmit, self-approve) and edits to a
  -- live ad always land back in the review queue.
  if new.status = 'active' and (old.status <> 'active' or changed) then
    new.status := 'pending';
    return new;
  end if;

  -- Editing a rejected/removed ad resubmits it for review.
  if changed and old.status = 'removed' then
    new.status := 'pending';
  end if;

  return new;
end;
$$;

drop trigger if exists moderate_listing_on_write on public.listings;
create trigger moderate_listing_on_write
  before insert or update on public.listings
  for each row execute function public.moderate_listing();

-- ============================================================
-- 5. REPORTS: admins can read and resolve every report
-- ============================================================
drop policy if exists "Users can view their own reports" on public.reports;
create policy "Users can view their own reports"
  on public.reports for select
  using (auth.uid() = reporter_id or (select public.is_admin()));

drop policy if exists "Admins can update reports" on public.reports;
create policy "Admins can update reports"
  on public.reports for update
  using (select public.is_admin());

-- Let PostgREST pick up the new function and policies immediately
notify pgrst, 'reload schema';

-- ============================================================
-- 6. MAKE YOURSELF AN ADMIN — edit the email below so it matches
--    the address you log in with, then run this part.
-- ============================================================
-- insert into public.admin_users (user_id)
-- select id from auth.users where email = 'YOUR_LOGIN_EMAIL'
-- on conflict (user_id) do nothing;
--
-- -- Check it worked (your row should appear):
-- select * from public.admin_users;
