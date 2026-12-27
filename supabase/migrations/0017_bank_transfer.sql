-- ============================================================
-- 0017 — MANUAL BANK-TRANSFER DETAILS (Promote 2 add-on, 27 Dec 2026)
--
-- Paystack isn't signed up yet, so priced orders need a second way to
-- be paid TODAY: the buyer transfers to the account below, the /pay
-- hub shows the exact amount + reference, and the admin settles it
-- from /admin/payments ("Mark as received" → settle_payment_order →
-- entitlement granted). One shared payment core, two methods.
--
-- The three columns live on premium_settings, which is publicly
-- readable by design (0015) so the /pay/<reference> hub can show them
-- without a new policy. NULL = bank transfer not offered (the launch
-- state until an account is entered from /admin/payments).
--
-- admin_set keeps its NULL = "leave unchanged" convention; '' or
-- whitespace CLEARS a field, which switches bank transfer off.
-- Idempotent: safe to run more than once.
-- ============================================================

alter table public.premium_settings
  add column if not exists bank_name text,
  add column if not exists bank_account_number text,
  add column if not exists bank_account_name text;

-- ------------------------------------------------------------
-- admin_get: include the new fields (settings.manage gate unchanged).
-- ------------------------------------------------------------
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
        'bank_name', s.bank_name,
        'bank_account_number', s.bank_account_number,
        'bank_account_name', s.bank_account_name,
        'updated_at', s.updated_at
      )
      from public.premium_settings s where s.id = 1)
  end;
$$;

-- ------------------------------------------------------------
-- admin_set: three new optional params. The signature changes, so the
-- old 5-arg overload must be dropped first — otherwise PostgREST sees
-- two matchable functions and every call fails as ambiguous.
-- No explicit grants existed on the old function (0015), and Postgres
-- defaults to PUBLIC execute, so drop + create is grant-safe.
-- ------------------------------------------------------------
drop function if exists public.admin_set_premium_settings(
  integer, integer, integer, integer, integer);

create or replace function public.admin_set_premium_settings(
  p_free_allowance integer default null,
  p_featured_kobo integer default null,
  p_pro_kobo integer default null,
  p_pack_size integer default null,
  p_pack_kobo integer default null,
  p_bank_name text default null,
  p_bank_account_number text default null,
  p_bank_account_name text default null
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
  if p_bank_account_number is not null and length(p_bank_account_number) > 30 then
    raise exception 'Account number is too long';
  end if;

  select jsonb_build_object(
           'free_allowance', s.free_allowance,
           'featured_kobo', s.featured_kobo,
           'pro_kobo', s.pro_kobo,
           'pack_size', s.pack_size,
           'pack_kobo', s.pack_kobo,
           'bank_name', s.bank_name,
           'bank_account_number', s.bank_account_number,
           'bank_account_name', s.bank_account_name
         )
    into v_prev
    from public.premium_settings s where s.id = 1;

  update public.premium_settings
     set free_allowance = coalesce(p_free_allowance, free_allowance),
         featured_kobo = coalesce(p_featured_kobo, featured_kobo),
         pro_kobo = coalesce(p_pro_kobo, pro_kobo),
         pack_size = coalesce(p_pack_size, pack_size),
         pack_kobo = coalesce(p_pack_kobo, pack_kobo),
         bank_name = case when p_bank_name is null then bank_name
                          else nullif(trim(p_bank_name), '') end,
         bank_account_number = case when p_bank_account_number is null then bank_account_number
                                    else nullif(trim(p_bank_account_number), '') end,
         bank_account_name = case when p_bank_account_name is null then bank_account_name
                                  else nullif(trim(p_bank_account_name), '') end,
         updated_at = now(),
         updated_by = auth.uid()
   where id = 1;

  select jsonb_build_object(
           'free_allowance', s.free_allowance,
           'featured_kobo', s.featured_kobo,
           'pro_kobo', s.pro_kobo,
           'pack_size', s.pack_size,
           'pack_kobo', s.pack_kobo,
           'bank_name', s.bank_name,
           'bank_account_number', s.bank_account_number,
           'bank_account_name', s.bank_account_name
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
