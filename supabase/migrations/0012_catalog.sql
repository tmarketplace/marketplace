-- Phase 3: categories & locations in the database
-- Run this in the Supabase SQL Editor (Dashboard → SQL Editor → New query → Run)
-- Requires 0010_admin_foundation.sql to have been run first (uses
-- has_permission / is_admin / admin_audit_logs).
-- Same content as RUN-THIS-IN-SUPABASE-5.sql on the Desktop.

-- ============================================================
-- 1. CATEGORIES — replaces the hardcoded CATEGORIES list.
--    kind:      'general' = normal ad form,
--               'property' = shows property type / purpose / bedrooms
--    no_condition: hide the New/Used question (jobs, services, property)
-- ============================================================
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  kind text not null default 'general' check (kind in ('general','property')),
  no_condition boolean not null default false,
  sort_order int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.categories enable row level security;

-- Public reads active rows only; staff see everything (so they can
-- manage inactive ones). Writes happen only through the RPCs below.
drop policy if exists "Public can read active categories" on public.categories;
create policy "Public can read active categories"
  on public.categories for select
  using (active = true or (select public.is_admin()));

-- ============================================================
-- 2. COUNTRIES + REGIONS (states) — replaces NIGERIAN_STATES.
--    currency lives on the country so a new country can bring its
--    own money without touching code. Deactivating a country or
--    region hides it from every dropdown on the public site.
-- ============================================================
create table if not exists public.countries (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  currency text not null default 'NGN',
  sort_order int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.countries enable row level security;

drop policy if exists "Public can read active countries" on public.countries;
create policy "Public can read active countries"
  on public.countries for select
  using (active = true or (select public.is_admin()));

create table if not exists public.regions (
  id uuid primary key default gen_random_uuid(),
  country_id uuid not null references public.countries(id) on delete cascade,
  name text not null,
  sort_order int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (country_id, name)
);

alter table public.regions enable row level security;

drop policy if exists "Public can read active regions" on public.regions;
create policy "Public can read active regions"
  on public.regions for select
  using (active = true or (select public.is_admin()));

create index if not exists regions_country_idx on public.regions (country_id, sort_order);

-- ============================================================
-- 3. SEED WITH WHAT THE SITE ALREADY USES — identical public
--    behaviour, now editable from /admin/catalog.
-- ============================================================
insert into public.categories (name, kind, no_condition, sort_order) values
  ('Mobile Phones',   'general', false, 1),
  ('Electronics',     'general', false, 2),
  ('Cars & Vehicles', 'general', false, 3),
  ('Furniture',       'general', false, 4),
  ('Fashion',         'general', false, 5),
  ('Jobs',            'general', true,  6),
  ('Real Estate',     'property', true, 7),
  ('Services',        'general', true,  8)
on conflict (name) do nothing;

insert into public.countries (name, currency, sort_order)
values ('Nigeria', 'NGN', 1)
on conflict (name) do nothing;

insert into public.regions (country_id, name, sort_order)
select c.id, v.name, v.ord
from public.countries c
cross join (values
  ('Abia',1), ('Adamawa',2), ('Akwa Ibom',3), ('Anambra',4), ('Bauchi',5),
  ('Bayelsa',6), ('Benue',7), ('Borno',8), ('Cross River',9), ('Delta',10),
  ('Ebonyi',11), ('Edo',12), ('Ekiti',13), ('Enugu',14), ('FCT (Abuja)',15),
  ('Gombe',16), ('Imo',17), ('Jigawa',18), ('Kaduna',19), ('Kano',20),
  ('Katsina',21), ('Kebbi',22), ('Kogi',23), ('Kwara',24), ('Lagos',25),
  ('Nasarawa',26), ('Niger',27), ('Ogun',28), ('Ondo',29), ('Osun',30),
  ('Oyo',31), ('Plateau',32), ('Rivers',33), ('Sokoto',34), ('Taraba',35),
  ('Yobe',36), ('Zamfara',37)
) as v(name, ord)
where c.name = 'Nigeria'
on conflict (country_id, name) do nothing;

-- ============================================================
-- 4. ADMIN RPCs — every write requires settings.manage and is
--    recorded in the audit log. Renames cascade to existing ads
--    so no ad ever points at a category/region that no longer
--    exists.
-- ============================================================
create or replace function public.admin_save_category(
  p_id uuid,
  p_name text,
  p_kind text,
  p_no_condition boolean,
  p_sort_order integer,
  p_active boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_old public.categories%rowtype;
  v_id uuid;
begin
  if not public.has_permission('settings.manage') then
    raise exception 'Not authorized to manage categories';
  end if;

  v_name := trim(p_name);
  if v_name is null or char_length(v_name) < 2 or char_length(v_name) > 60 then
    raise exception 'Category name must be 2-60 characters';
  end if;
  if p_kind not in ('general','property') then
    raise exception 'Invalid category kind';
  end if;

  if p_id is null then
    insert into public.categories (name, kind, no_condition, sort_order, active)
    values (v_name, p_kind, coalesce(p_no_condition, false),
            coalesce(p_sort_order, 0), coalesce(p_active, true))
    returning id into v_id;

    insert into public.admin_audit_logs (actor_id, action, target_type, target_id, details)
    values (auth.uid(), 'category.create', 'category', v_id::text,
            jsonb_build_object('name', v_name, 'kind', p_kind));

    return jsonb_build_object('id', v_id, 'name', v_name);
  end if;

  select * into v_old from public.categories where id = p_id;
  if not found then
    raise exception 'Category not found';
  end if;

  update public.categories
  set name = v_name,
      kind = p_kind,
      no_condition = coalesce(p_no_condition, false),
      sort_order = coalesce(p_sort_order, sort_order),
      active = coalesce(p_active, active)
  where id = p_id;

  -- Rename cascades to ads already using the old name (listings.category
  -- is plain text; status is untouched so no moderation triggers fire).
  if v_old.name is distinct from v_name then
    update public.listings set category = v_name where category = v_old.name;
  end if;

  insert into public.admin_audit_logs (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'category.update', 'category', p_id::text,
          jsonb_build_object(
            'name', v_name,
            'old_name', v_old.name,
            'active', coalesce(p_active, v_old.active),
            'renamed', v_old.name is distinct from v_name
          ));

  return jsonb_build_object('id', p_id, 'name', v_name);
end;
$$;

create or replace function public.admin_delete_category(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
begin
  if not public.has_permission('settings.manage') then
    raise exception 'Not authorized to manage categories';
  end if;

  select name into v_name from public.categories where id = p_id;
  if not found then
    raise exception 'Category not found';
  end if;

  if exists (select 1 from public.listings where category = v_name) then
    raise exception 'Ads still use "%": deactivate it instead of deleting', v_name;
  end if;

  delete from public.categories where id = p_id;

  insert into public.admin_audit_logs (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'category.delete', 'category', p_id::text,
          jsonb_build_object('name', v_name));
end;
$$;

create or replace function public.admin_save_country(
  p_id uuid,
  p_name text,
  p_currency text,
  p_sort_order integer,
  p_active boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_currency text;
  v_old public.countries%rowtype;
  v_id uuid;
begin
  if not public.has_permission('settings.manage') then
    raise exception 'Not authorized to manage locations';
  end if;

  v_name := trim(p_name);
  if v_name is null or char_length(v_name) < 2 or char_length(v_name) > 60 then
    raise exception 'Country name must be 2-60 characters';
  end if;

  v_currency := upper(trim(coalesce(p_currency, 'NGN')));
  if char_length(v_currency) <> 3 or v_currency !~ '^[A-Z]{3}$' then
    raise exception 'Currency must be a 3-letter code like NGN';
  end if;

  if p_id is null then
    insert into public.countries (name, currency, sort_order, active)
    values (v_name, v_currency, coalesce(p_sort_order, 0), coalesce(p_active, true))
    returning id into v_id;

    insert into public.admin_audit_logs (actor_id, action, target_type, target_id, details)
    values (auth.uid(), 'country.create', 'country', v_id::text,
            jsonb_build_object('name', v_name, 'currency', v_currency));

    return jsonb_build_object('id', v_id, 'name', v_name);
  end if;

  select * into v_old from public.countries where id = p_id;
  if not found then
    raise exception 'Country not found';
  end if;

  update public.countries
  set name = v_name,
      currency = v_currency,
      sort_order = coalesce(p_sort_order, sort_order),
      active = coalesce(p_active, active)
  where id = p_id;

  insert into public.admin_audit_logs (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'country.update', 'country', p_id::text,
          jsonb_build_object('name', v_name, 'old_name', v_old.name,
                             'currency', v_currency));

  return jsonb_build_object('id', p_id, 'name', v_name);
end;
$$;

create or replace function public.admin_delete_country(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
begin
  if not public.has_permission('settings.manage') then
    raise exception 'Not authorized to manage locations';
  end if;

  select name into v_name from public.countries where id = p_id;
  if not found then
    raise exception 'Country not found';
  end if;

  if exists (select 1 from public.regions where country_id = p_id) then
    raise exception 'Remove the regions of "%" first', v_name;
  end if;

  delete from public.countries where id = p_id;

  insert into public.admin_audit_logs (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'country.delete', 'country', p_id::text,
          jsonb_build_object('name', v_name));
end;
$$;

create or replace function public.admin_save_region(
  p_id uuid,
  p_country_id uuid,
  p_name text,
  p_sort_order integer,
  p_active boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_old public.regions%rowtype;
  v_id uuid;
begin
  if not public.has_permission('settings.manage') then
    raise exception 'Not authorized to manage locations';
  end if;

  v_name := trim(p_name);
  if v_name is null or char_length(v_name) < 2 or char_length(v_name) > 60 then
    raise exception 'Region name must be 2-60 characters';
  end if;

  if p_id is null then
    if not exists (select 1 from public.countries where id = p_country_id) then
      raise exception 'Country not found';
    end if;

    insert into public.regions (country_id, name, sort_order, active)
    values (p_country_id, v_name, coalesce(p_sort_order, 0), coalesce(p_active, true))
    returning id into v_id;

    insert into public.admin_audit_logs (actor_id, action, target_type, target_id, details)
    values (auth.uid(), 'region.create', 'region', v_id::text,
            jsonb_build_object('name', v_name));

    return jsonb_build_object('id', v_id, 'name', v_name);
  end if;

  select * into v_old from public.regions where id = p_id;
  if not found then
    raise exception 'Region not found';
  end if;

  if exists (
    select 1 from public.regions
    where country_id = v_old.country_id and name = v_name and id <> p_id
  ) then
    raise exception 'A region named "%" already exists there', v_name;
  end if;

  update public.regions
  set name = v_name,
      sort_order = coalesce(p_sort_order, sort_order),
      active = coalesce(p_active, active)
  where id = p_id;

  -- Rename cascades to ads: location is stored as "City, Region".
  if v_old.name is distinct from v_name then
    update public.listings
    set location = left(location, length(location) - length(v_old.name)) || v_name
    where location like '%, ' || v_old.name
       or location = v_old.name;
  end if;

  insert into public.admin_audit_logs (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'region.update', 'region', p_id::text,
          jsonb_build_object(
            'name', v_name,
            'old_name', v_old.name,
            'active', coalesce(p_active, v_old.active),
            'renamed', v_old.name is distinct from v_name
          ));

  return jsonb_build_object('id', p_id, 'name', v_name);
end;
$$;

create or replace function public.admin_delete_region(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
begin
  if not public.has_permission('settings.manage') then
    raise exception 'Not authorized to manage locations';
  end if;

  select name into v_name from public.regions where id = p_id;
  if not found then
    raise exception 'Region not found';
  end if;

  if exists (
    select 1 from public.listings
    where location like '%, ' || v_name or location = v_name
  ) then
    raise exception 'Ads still use "%": deactivate it instead of deleting', v_name;
  end if;

  delete from public.regions where id = p_id;

  insert into public.admin_audit_logs (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'region.delete', 'region', p_id::text,
          jsonb_build_object('name', v_name));
end;
$$;

-- Let PostgREST pick up the new functions and tables immediately
notify pgrst, 'reload schema';

-- ============================================================
-- 5. VERIFY — 8 categories, 1 country, 37 regions:
--     select count(*) from public.categories;   -- 8
--     select count(*) from public.regions;      -- 37
--     select name, kind, no_condition from public.categories order by sort_order;
-- ============================================================
