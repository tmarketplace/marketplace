-- ============================================================
-- TONLISTS — ONE-TIME SETUP (copy everything in this file)
--
-- HOW TO RUN THIS:
--   1. Go to https://supabase.com  →  log in  →  pick your project
--   2. Click "SQL Editor" in the left menu  →  "New query"
--   3. Click inside the big empty box, then press Ctrl+V (paste)
--   4. Before you click Run: find YOUR_LOGIN_EMAIL near the bottom
--      and type your real login email address between the quotes
--   5. Click "Run" (bottom right)
--   6. You should see "Success. No rows returned"
-- ============================================================


-- ============================================================
-- PART 1 (from 0007_moderation.sql): admin table + review queue
-- ============================================================

-- ADMIN USERS: only these accounts may approve ads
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

-- ALLOW THE 'pending' STATUS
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

-- RLS: the public sees only 'active' ads; owners see their own
-- (any status); admins see everything; chat participants keep
-- seeing the ad they're discussing (even after it sells or
-- goes back into review).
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

-- FORCE NON-ADMINS THROUGH REVIEW (insert + update trigger)
-- Runs even if someone calls the API directly and skips the app.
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

-- REPORTS: admins can read and resolve every report
drop policy if exists "Users can view their own reports" on public.reports;
create policy "Users can view their own reports"
  on public.reports for select
  using (auth.uid() = reporter_id or (select public.is_admin()));

drop policy if exists "Admins can update reports" on public.reports;
create policy "Admins can update reports"
  on public.reports for update
  using (public.is_admin());


-- ============================================================
-- PART 2 (from 0008_chat_read_clock.sql): fixes stuck unread badges
-- ============================================================

create or replace function public.mark_conversation_read(p_conversation_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.conversations
  set buyer_last_read = case when buyer_id = auth.uid() then now() else buyer_last_read end,
      seller_last_read = case when seller_id = auth.uid() then now() else seller_last_read end
  where id = p_conversation_id
    and (buyer_id = auth.uid() or seller_id = auth.uid());
end;
$$;

-- Let PostgREST pick up the new function and policies immediately
notify pgrst, 'reload schema';


-- ============================================================
-- PART 3: MAKE YOURSELF THE ADMIN
-- ⚠️ REPLACE 'YOUR_LOGIN_EMAIL' BELOW WITH YOUR REAL LOGIN EMAIL
--    (the address you use to log in to Tonlists), keeping the quotes.
--    Example:  where email = 'tony@gmail.com'
-- ============================================================
insert into public.admin_users (user_id)
select id from auth.users where email = 'YOUR_LOGIN_EMAIL'
on conflict (user_id) do nothing;

-- Check it worked — you should see one row with your user id:
select u.email, a.user_id, a.created_at
from public.admin_users a
join auth.users u on u.id = a.user_id;
