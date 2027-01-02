-- ============================================================
-- RUN-34 — Pricing page public/private switch (Tony, 1 Jan)
--
-- One new boolean on the existing single-row premium_settings
-- table, plus ONE new RPC to flip it. Nothing else changes:
-- no existing function, table, policy or column is touched, so
-- the test suite (498) cannot be affected by running this.
--
--   pricing_page_public  default FALSE = /pricing is HIDDEN.
--                        The site behaves exactly the same with
--                        or without this file, so it can run
--                        before or after the deploy.
--
-- What "hidden" means, implemented in code (not here):
--   * GET /pricing        -> 307 redirect to / (server layout)
--   * /pricing metadata   -> robots noindex while hidden
--   * every link to it    -> gone (header, footer, homepage CTA)
--   * in-app upgrade CTAs -> gone (GoPro / Feature buttons)
--   The ⭐ Pro badge and the "Featured until ..." chip stay: those
--   are status, not advertising.
--
-- Why an RPC instead of a direct update: RLS on premium_settings
-- is SELECT-only for everyone (0015), by design — prices and
-- settings are only ever written by security-definer functions.
--
-- Callable by: settings.manage (owner has it automatically).
-- Audit-logged to admin_audit_logs as 'settings.pricing_page'.
-- ============================================================

alter table public.premium_settings
  add column if not exists pricing_page_public boolean not null default false;

create or replace function public.admin_set_pricing_page_public(
  p_public boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prev boolean;
  v_next boolean;
begin
  if p_public is null then
    raise exception 'pricing_page_public is required';
  end if;
  if not public.has_permission('settings.manage') then
    raise exception 'Not authorized to change settings';
  end if;

  select s.pricing_page_public into v_prev
    from public.premium_settings s where s.id = 1;

  update public.premium_settings
     set pricing_page_public = p_public,
         updated_at = now(),
         updated_by = auth.uid()
   where id = 1;

  select s.pricing_page_public into v_next
    from public.premium_settings s where s.id = 1;

  insert into public.admin_audit_logs
    (actor_id, action, target_type, target_id, details)
  values
    (auth.uid(), 'settings.pricing_page', 'settings', 'pricing_page',
     jsonb_build_object('from', v_prev, 'to', v_next));

  return jsonb_build_object('pricing_page_public', v_next);
end;
$$;

-- Verify (expect true/false as set; and one audit row after a flip):
--   select pricing_page_public, updated_at from public.premium_settings where id = 1;
--   select action, details from public.admin_audit_logs
--    where action = 'settings.pricing_page' order by created_at desc limit 1;
