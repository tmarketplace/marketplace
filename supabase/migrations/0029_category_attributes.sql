-- ============================================================
-- RUN-22 — Beat Jiji Wave 2: full specs system (Tony, 29 Dec)
--
-- Admin-managed spec fields per category (Jiji's "Specifications"):
--   category_attributes       one row per field (Battery, Mileage,
--                             RAM, Size ...) — category, name, type
--                             (text / number / select), options for
--                             select fields, required, position, active
--   listing_attribute_values  what each ad says for that field
--
-- Where it plugs in:
--   * Admin > Categories & locations > Attributes manages the fields
--     (admin_save_attribute / admin_delete_attribute — settings.manage,
--     audit-logged, same contract as 0012/0014's RPCs);
--   * the post and edit forms render the fields for the chosen category
--     and save the values with the ad (owner-only, enforced by RLS);
--   * ad pages show a Specifications table (Show more past 6 rows) and
--     Google sees it too (JSON-LD additionalProperty).
--
-- Additive + idempotent, safe to re-run. Before it runs the site
-- degrades to "no spec fields anywhere" — every read is error-guarded
-- and the admin section offers this file.
-- ============================================================

create table if not exists public.category_attributes (
  id uuid primary key default gen_random_uuid(),
  category text not null,
  name text not null,
  kind text not null default 'text',
  options text[] not null default '{}',
  required boolean not null default false,
  position integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint category_attributes_kind_check
    check (kind in ('text', 'number', 'select')),
  constraint category_attributes_name_check
    check (char_length(name) between 2 and 60),
  constraint category_attributes_category_name_key unique (category, name)
);

create table if not exists public.listing_attribute_values (
  listing_id uuid not null references public.listings(id) on delete cascade,
  attribute_id uuid not null references public.category_attributes(id) on delete cascade,
  value text not null,
  created_at timestamptz not null default now(),
  primary key (listing_id, attribute_id)
);

alter table public.category_attributes enable row level security;
alter table public.listing_attribute_values enable row level security;

-- Reads are public (post form, ad pages, JSON-LD). Field definitions
-- are written ONLY by the admin RPCs below (security definer, so no
-- write policy here — anon/authenticated inserts hit RLS and fail).
drop policy if exists "Attributes are public" on public.category_attributes;
create policy "Attributes are public"
  on public.category_attributes for select
  using (true);

-- An ad's values are public (like the ad itself) ...
drop policy if exists "Ad values are public" on public.listing_attribute_values;
create policy "Ad values are public"
  on public.listing_attribute_values for select
  using (true);

-- ... but only the ad's owner may change them — the same "Users can
-- update their own listings" rule, one level down.
drop policy if exists "Owners write their ad's values" on public.listing_attribute_values;
create policy "Owners write their ad's values"
  on public.listing_attribute_values for all
  using (
    auth.uid() = (select user_id from public.listings where id = listing_id)
  )
  with check (
    auth.uid() = (select user_id from public.listings where id = listing_id)
  );

-- ============================================================
-- ADMIN RPCs — same contract as 0012/0014: settings.manage,
-- audit-logged, idempotent create/update by id.
-- ============================================================
create or replace function public.admin_save_attribute(
  p_id uuid,
  p_category text,
  p_name text,
  p_kind text,
  p_options text[],
  p_required boolean,
  p_position integer,
  p_active boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_category text;
  v_kind text;
  v_id uuid;
begin
  if not public.has_permission('settings.manage') then
    raise exception 'Not authorized to manage attributes';
  end if;

  v_name := trim(p_name);
  if v_name is null or char_length(v_name) < 2 or char_length(v_name) > 60 then
    raise exception 'Field name must be 2-60 characters';
  end if;

  v_category := trim(coalesce(p_category, ''));
  if v_category = '' then
    raise exception 'Pick a category';
  end if;

  v_kind := coalesce(p_kind, 'text');
  if v_kind not in ('text', 'number', 'select') then
    raise exception 'Field type must be text, number or select';
  end if;

  if v_kind = 'select' and coalesce(array_length(p_options, 1), 0) < 1 then
    raise exception 'List fields need at least one option';
  end if;

  if p_id is null then
    insert into public.category_attributes
      (category, name, kind, options, required, position, active)
    values
      (v_category, v_name, v_kind,
       case when v_kind = 'select' then coalesce(p_options, '{}') else '{}' end,
       coalesce(p_required, false), coalesce(p_position, 0), coalesce(p_active, true))
    returning id into v_id;

    insert into public.admin_audit_logs (actor_id, action, target_type, target_id, details)
    values (auth.uid(), 'attribute.create', 'category_attribute', v_id::text,
            jsonb_build_object('category', v_category, 'name', v_name));

    return jsonb_build_object('id', v_id, 'name', v_name);
  end if;

  update public.category_attributes
  set category = v_category,
      name = v_name,
      kind = v_kind,
      options = case when v_kind = 'select' then coalesce(p_options, '{}') else '{}' end,
      required = coalesce(p_required, false),
      position = coalesce(p_position, 0),
      active = coalesce(p_active, true)
  where id = p_id
  returning id into v_id;

  if v_id is null then
    raise exception 'Field not found';
  end if;

  insert into public.admin_audit_logs (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'attribute.update', 'category_attribute', p_id::text,
          jsonb_build_object('category', v_category, 'name', v_name,
                             'active', coalesce(p_active, true)));

  return jsonb_build_object('id', p_id, 'name', v_name);
end;
$$;

create or replace function public.admin_delete_attribute(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
begin
  if not public.has_permission('settings.manage') then
    raise exception 'Not authorized to manage attributes';
  end if;

  select name into v_name from public.category_attributes where id = p_id;
  if not found then
    raise exception 'Field not found';
  end if;

  -- Values mean nothing without their field — they cascade.
  delete from public.category_attributes where id = p_id;

  insert into public.admin_audit_logs (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'attribute.delete', 'category_attribute', p_id::text,
          jsonb_build_object('name', v_name));
end;
$$;
