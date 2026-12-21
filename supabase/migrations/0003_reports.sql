-- Phase 5: reporting / moderation
-- Run this in the Supabase SQL Editor (Dashboard → SQL Editor → New query → Run)

-- ============================================================
-- REPORTS: users flag bad ads or bad actors
-- ============================================================
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users(id) on delete cascade,
  listing_id uuid references public.listings(id) on delete cascade,
  reported_user_id uuid references auth.users(id) on delete set null,
  reason text not null check (char_length(reason) between 1 and 100),
  details text check (details is null or char_length(details) <= 2000),
  status text not null default 'open' check (status in ('open', 'reviewed', 'dismissed')),
  created_at timestamptz not null default now()
);

create index if not exists reports_status_idx on public.reports (status, created_at desc);
create index if not exists reports_listing_idx on public.reports (listing_id);

alter table public.reports enable row level security;

-- Anyone can report (as themselves), nobody but you sees your own reports.
-- Reviewing reports happens in the dashboard (no public admin UI yet).
create policy "Users can submit reports"
  on public.reports for insert
  with check (auth.uid() = reporter_id);

create policy "Users can view their own reports"
  on public.reports for select
  using (auth.uid() = reporter_id);

-- Let PostgREST pick up the new table immediately
notify pgrst, 'reload schema';
