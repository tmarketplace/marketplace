-- Phase 4: buyer/seller chat
-- Run this in the Supabase SQL Editor (Dashboard → SQL Editor → New query → Run)

-- ============================================================
-- 1. CONVERSATIONS: one thread per (listing + buyer)
-- ============================================================
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  buyer_id uuid not null references auth.users(id) on delete cascade,
  seller_id uuid not null references auth.users(id) on delete cascade,
  -- when each side last opened the thread (drives unread badges)
  buyer_last_read timestamptz not null default now(),
  seller_last_read timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (buyer_id <> seller_id)
);

-- a buyer gets one thread per listing (no duplicates)
create unique index if not exists conversations_listing_buyer_idx
  on public.conversations (listing_id, buyer_id);

create index if not exists conversations_buyer_idx on public.conversations (buyer_id);
create index if not exists conversations_seller_idx on public.conversations (seller_id);

alter table public.conversations enable row level security;

create policy "Participants can view their conversations"
  on public.conversations for select
  using (auth.uid() = buyer_id or auth.uid() = seller_id);

create policy "Buyers can start conversations"
  on public.conversations for insert
  with check (auth.uid() = buyer_id);

create policy "Participants can update read timestamps"
  on public.conversations for update
  using (auth.uid() = buyer_id or auth.uid() = seller_id)
  with check (auth.uid() = buyer_id or auth.uid() = seller_id);

-- ============================================================
-- 2. MESSAGES
-- ============================================================
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 5000),
  created_at timestamptz not null default now()
);

create index if not exists messages_conversation_idx
  on public.messages (conversation_id, created_at);

alter table public.messages enable row level security;

-- Helper: is the current user a participant of this conversation?
-- (security definer so policies can check without triggering RLS recursion)
create or replace function public.is_conversation_participant(conv_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.conversations
    where id = conv_id
      and (buyer_id = auth.uid() or seller_id = auth.uid())
  );
$$;

create policy "Participants can read messages"
  on public.messages for select
  using (public.is_conversation_participant(conversation_id));

create policy "Participants can send messages"
  on public.messages for insert
  with check (
    sender_id = auth.uid()
    and public.is_conversation_participant(conversation_id)
  );

create policy "Senders can delete their own messages"
  on public.messages for delete
  using (sender_id = auth.uid());

-- Keep conversation ordering fresh: bump updated_at on every new message
create or replace function public.touch_conversation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.conversations
  set updated_at = now()
  where id = new.conversation_id;
  return new;
end;
$$;

drop trigger if exists messages_touch_conversation on public.messages;
create trigger messages_touch_conversation
  after insert on public.messages
  for each row execute function public.touch_conversation();

-- ============================================================
-- 3. Unread count for the header badge (one number, fast)
-- ============================================================
create or replace function public.my_unread_count()
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::int
  from public.messages m
  join public.conversations c on c.id = m.conversation_id
  where m.sender_id <> auth.uid()
    and (c.buyer_id = auth.uid() or c.seller_id = auth.uid())
    and m.created_at > (
      case when c.buyer_id = auth.uid()
           then c.buyer_last_read
           else c.seller_last_read end
    );
$$;

-- ============================================================
-- 4. Realtime: push new messages to open chat windows
-- ============================================================
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end $$;
