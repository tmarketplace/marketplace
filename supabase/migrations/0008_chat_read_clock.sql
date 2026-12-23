-- Phase 11: chat read-receipts must use the SERVER clock
-- Run this in the Supabase SQL Editor (Dashboard → SQL Editor → New query → Run)
--
-- Why: message created_at is set by the database (server clock), but the app
-- used to stamp *_last_read from the device clock. If a device clock lags the
-- server (even by a couple of seconds), messages look "newer" than the read
-- marker and the unread badge gets stuck forever. Stamping the marker with
-- now() — the same clock as created_at — fixes it for every device.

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

-- Let PostgREST pick up the new function immediately
notify pgrst, 'reload schema';
