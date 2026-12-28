-- ============================================================
-- 0024_chat_first_message.sql — threads are born with their first message
--
-- Tony's complaint (28 Dec): pressing "Chat with seller" created the
-- conversation immediately, so empty chats cluttered both inboxes
-- even when the buyer never typed anything. The app now opens a
-- quick-message popup instead ("Is this still available?" etc.) and
-- calls send_first_message() only when a message is actually sent —
-- one atomic function (get-or-create the thread + insert the
-- message) so a failed send can never leave an orphan empty thread
-- behind.
--
-- The second half cleans up every message-less conversation the old
-- click-to-create flow already left behind. Nothing else in the
-- app creates threads, so after this runs there are no empty chats
-- at all.
--
-- Security: NOT security definer — it runs as the caller, so every
-- RLS policy still applies (a buyer can only start their own thread
-- for a listing they can see; only participants can add messages;
-- auth.uid() nulls are rejected before anything touches the DB).
--
-- ADDITIVE + idempotent: create or replace + a delete that finds
-- nothing on re-run. Returns both ids so the popup can fire the
-- new-message email exactly like the thread composer does.
-- ============================================================

create or replace function public.send_first_message(p_listing_id uuid, p_body text)
returns table (conversation_id uuid, message_id uuid)
language plpgsql
as $$
declare
  v_buyer uuid := auth.uid();
  v_seller uuid;
  v_conv uuid;
  v_msg uuid;
  v_body text := coalesce(trim(p_body), '');
begin
  if v_buyer is null then
    raise exception 'You must be signed in';
  end if;
  if v_body = '' or char_length(v_body) > 5000 then
    raise exception 'Message must be 1-5000 characters';
  end if;

  -- RLS decides: an invisible (removed/queued) listing reads as null
  select user_id into v_seller
  from public.listings where id = p_listing_id;
  if v_seller is null then
    raise exception 'Listing not found';
  end if;
  if v_seller = v_buyer then
    raise exception 'You cannot message yourself';
  end if;

  -- Reuse this buyer's thread for this listing, or create it now.
  select id into v_conv
  from public.conversations
  where listing_id = p_listing_id and buyer_id = v_buyer;
  if v_conv is null then
    insert into public.conversations (listing_id, buyer_id, seller_id)
    values (p_listing_id, v_buyer, v_seller)
    returning id into v_conv;
  end if;

  -- The messages_touch_conversation trigger (0002) bumps the
  -- thread's updated_at so it sorts to the top of both inboxes.
  insert into public.messages (conversation_id, sender_id, body)
  values (v_conv, v_buyer, v_body)
  returning id into v_msg;

  return query select v_conv, v_msg;
end;
$$;

-- Cleanup: every conversation the old click-to-create flow left
-- behind with no messages. Idempotent — finds nothing on re-run.
delete from public.conversations
where not exists (
  select 1 from public.messages
  where messages.conversation_id = conversations.id
);
