-- Stage 6 finish: cities table (city stops being a free-text field).
-- Run this in the Supabase SQL Editor (Dashboard → SQL Editor → New query → Run)
-- Requires 0012_catalog.sql to have been run first (uses regions, countries,
-- has_permission, admin_audit_logs).
-- Same content as RUN-THIS-IN-SUPABASE-7.sql on the Desktop.

-- ============================================================
-- 1. CITIES — child of regions. Adverts still store location as
--    plain "City, State" text; this table only drives the
--    dropdowns, filters and deep links. Public reads active rows
--    only; staff see everything so they can manage inactive ones.
-- ============================================================
create table if not exists public.cities (
  id uuid primary key default gen_random_uuid(),
  region_id uuid not null references public.regions(id) on delete cascade,
  name text not null,
  sort_order int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (region_id, name)
);

alter table public.cities enable row level security;

drop policy if exists "Public can read active cities" on public.cities;
create policy "Public can read active cities"
  on public.cities for select
  using (active = true or (select public.is_admin()));

create index if not exists cities_region_idx on public.cities (region_id, sort_order);

-- ============================================================
-- 2. SEED — the major city of every state, plus the ones people
--    actually search for. Deactivating or renaming any of them is
--    done from /admin/catalog once the city UI ships.
-- ============================================================
insert into public.cities (region_id, name, sort_order)
select x.region_id, x.city, x.ord
from (
  select r.id as region_id,
         v.city,
         row_number() over (partition by r.id order by v.city) as ord
  from public.regions r
  join public.countries c on c.id = r.country_id
  cross join (values
    ('Abia','Aba'), ('Abia','Arochukwu'), ('Abia','Isuikwuato'),
    ('Abia','Ohafia'), ('Abia','Umuahia'),
    ('Adamawa','Jimeta'), ('Adamawa','Mubi'), ('Adamawa','Numan'),
    ('Adamawa','Yola'),
    ('Akwa Ibom','Abak'), ('Akwa Ibom','Eket'), ('Akwa Ibom','Ikot Ekpene'),
    ('Akwa Ibom','Oron'), ('Akwa Ibom','Uyo'),
    ('Anambra','Awka'), ('Anambra','Ekwulobia'), ('Anambra','Nnewi'),
    ('Anambra','Ogidi'), ('Anambra','Onitsha'),
    ('Bauchi','Jama''are'), ('Bauchi','Azare'), ('Bauchi','Bauchi'),
    ('Bauchi','Dass'), ('Bauchi','Misau'),
    ('Bayelsa','Oporoma'), ('Bayelsa','Sagbama'), ('Bayelsa','Twon-Brass'),
    ('Bayelsa','Yenagoa'),
    ('Benue','Gboko'), ('Benue','Katsina-Ala'), ('Benue','Makurdi'),
    ('Benue','Otukpo'), ('Benue','Vandeikya'),
    ('Borno','Bama'), ('Borno','Biu'), ('Borno','Damboa'),
    ('Borno','Maiduguri'), ('Borno','Monguno'),
    ('Cross River','Akamkpa'), ('Cross River','Calabar'), ('Cross River','Ikom'),
    ('Cross River','Ogoja'), ('Cross River','Ugep'),
    ('Delta','Asaba'), ('Delta','Burutu'), ('Delta','Ogwashi-Uku'),
    ('Delta','Sapele'), ('Delta','Ughelli'), ('Delta','Warri'),
    ('Ebonyi','Abakaliki'), ('Ebonyi','Afikpo'), ('Ebonyi','Izagbo'),
    ('Ebonyi','Onueke'),
    ('Edo','Auchi'), ('Edo','Benin City'), ('Edo','Ekpoma'),
    ('Edo','Igoba'), ('Edo','Irrua'),
    ('Ekiti','Ado-Ekiti'), ('Ekiti','Emure-Ekiti'), ('Ekiti','Ijero'),
    ('Ekiti','Ikere-Ekiti'), ('Ekiti','Ilawe-Ekiti'),
    ('Enugu','Abakpa'), ('Enugu','Agbani'), ('Enugu','Enugu'),
    ('Enugu','Nsukka'), ('Enugu','Oji-River'),
    ('FCT (Abuja)','Abuja'), ('FCT (Abuja)','Gwagwalada'), ('FCT (Abuja)','Karu'),
    ('FCT (Abuja)','Kubwa'), ('FCT (Abuja)','Lugbe'), ('FCT (Abuja)','Nyanya'),
    ('Gombe','Billiri'), ('Gombe','Dukku'), ('Gombe','Gombe'),
    ('Gombe','Kaltungo'), ('Gombe','Talase'),
    ('Imo','Mbaise'), ('Imo','Ohaji'), ('Imo','Okigwe'),
    ('Imo','Orlu'), ('Imo','Owerri'),
    ('Jigawa','Babura'), ('Jigawa','Dutse'), ('Jigawa','Gumel'),
    ('Jigawa','Hadejia'), ('Jigawa','Ringim'),
    ('Kaduna','Kaduna'), ('Kaduna','Kagoro'), ('Kaduna','Kafanchan'),
    ('Kaduna','Sabon-Gari'), ('Kaduna','Zaria'),
    ('Kano','Danbatta'), ('Kano','Gwarzo'), ('Kano','Kano'),
    ('Kano','Rano'), ('Kano','Wudil'),
    ('Katsina','Batagarawa'), ('Katsina','Daura'), ('Katsina','Funtua'),
    ('Katsina','Katsina'), ('Katsina','Malumfashi'),
    ('Kebbi','Argungu'), ('Kebbi','Birnin Kebbi'), ('Kebbi','Gwandu'),
    ('Kebbi','Yauri'), ('Kebbi','Zuru'),
    ('Kogi','Ankpa'), ('Kogi','Anyigba'), ('Kogi','Idah'),
    ('Kogi','Kabba'), ('Kogi','Lokoja'), ('Kogi','Okene'),
    ('Kwara','Ilorin'), ('Kwara','Jebba'), ('Kwara','Lafiagi'),
    ('Kwara','Offa'), ('Kwara','Share'),
    ('Lagos','Agege'), ('Lagos','Ajah'), ('Lagos','Badagry'),
    ('Lagos','Epe'), ('Lagos','Festac'), ('Lagos','Ikeja'),
    ('Lagos','Ikorodu'), ('Lagos','Lagos'), ('Lagos','Lekki'),
    ('Lagos','Mushin'), ('Lagos','Ojo'), ('Lagos','Surulere'),
    ('Lagos','Victoria Island'), ('Lagos','Yaba'),
    ('Nasarawa','Akwanga'), ('Nasarawa','Doma'), ('Nasarawa','Karu'),
    ('Nasarawa','Keffi'), ('Nasarawa','Lafia'), ('Nasarawa','Mararaba'),
    ('Niger','Bida'), ('Niger','Kontagora'), ('Niger','Lapai'),
    ('Niger','Minna'), ('Niger','Mokwa'), ('Niger','Suleja'),
    ('Ogun','Abeokuta'), ('Ogun','Ado-Odo/Ota'), ('Ogun','Ifo'),
    ('Ogun','Ijebu-Ode'), ('Ogun','Ilaro'), ('Ogun','Mowe'),
    ('Ogun','Sagamu'), ('Ogun','Sango-Otta'),
    ('Ondo','Akure'), ('Ondo','Ikare'), ('Ondo','Okitipupa'),
    ('Ondo','Ondo'), ('Ondo','Ore'), ('Ondo','Owo'),
    ('Osun','Ede'), ('Osun','Ife'), ('Osun','Ikirun'),
    ('Osun','Ilesha'), ('Osun','Iwo'), ('Osun','Osogbo'),
    ('Oyo','Ibadan'), ('Oyo','Iseyin'), ('Oyo','Kisi'),
    ('Oyo','Ogbomoso'), ('Oyo','Oyo'), ('Oyo','Saki'),
    ('Plateau','Barkin-Ladi'), ('Plateau','Jos'), ('Plateau','Pankshin'),
    ('Plateau','Shendam'), ('Plateau','Wase'),
    ('Rivers','Bori'), ('Rivers','Bonny'), ('Rivers','Degema'),
    ('Rivers','Diobu'), ('Rivers','Eleme'), ('Rivers','Obio/Akpor'),
    ('Rivers','Okrika'), ('Rivers','Port Harcourt'),
    ('Sokoto','Damba'), ('Sokoto','Illela'), ('Sokoto','Rabah'),
    ('Sokoto','Sokoto'), ('Sokoto','Wurno'),
    ('Taraba','Gashaka'), ('Taraba','Ibi'), ('Taraba','Jalingo'),
    ('Taraba','Sardauna'), ('Taraba','Takum'), ('Taraba','Wukari'),
    ('Yobe','Bursari'), ('Yobe','Damaturu'), ('Yobe','Geidam'),
    ('Yobe','Nguru'), ('Yobe','Potiskum'),
    ('Zamfara','Anka'), ('Zamfara','Bukkuyum'), ('Zamfara','Gusau'),
    ('Zamfara','Kaura Namoda'), ('Zamfara','Maru'), ('Zamfara','Talata-Mafara')
  ) as v(state, city)
  where c.name = 'Nigeria' and r.name = v.state
) x
on conflict (region_id, name) do nothing;

-- ============================================================
-- 3. ADMIN RPCs — same contract as 0012's: every write needs
--    settings.manage, is audit-logged, renames cascade into
--    existing ads (location is stored as "City, State"), and
--    anything still in use must be deactivated rather than
--    deleted.
-- ============================================================
create or replace function public.admin_save_city(
  p_id uuid,
  p_region_id uuid,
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
  v_old public.cities%rowtype;
  v_id uuid;
begin
  if not public.has_permission('settings.manage') then
    raise exception 'Not authorized to manage locations';
  end if;

  v_name := trim(p_name);
  if v_name is null or char_length(v_name) < 2 or char_length(v_name) > 60 then
    raise exception 'City name must be 2-60 characters';
  end if;

  if p_id is null then
    if not exists (select 1 from public.regions where id = p_region_id) then
      raise exception 'Region not found';
    end if;

    insert into public.cities (region_id, name, sort_order, active)
    values (p_region_id, v_name, coalesce(p_sort_order, 0), coalesce(p_active, true))
    returning id into v_id;

    insert into public.admin_audit_logs (actor_id, action, target_type, target_id, details)
    values (auth.uid(), 'city.create', 'city', v_id::text,
            jsonb_build_object('name', v_name));

    return jsonb_build_object('id', v_id, 'name', v_name);
  end if;

  select * into v_old from public.cities where id = p_id;
  if not found then
    raise exception 'City not found';
  end if;

  if exists (
    select 1 from public.cities
    where region_id = v_old.region_id and name = v_name and id <> p_id
  ) then
    raise exception 'A city named "%" already exists there', v_name;
  end if;

  update public.cities
  set region_id = coalesce(p_region_id, region_id),
      name = v_name,
      sort_order = coalesce(p_sort_order, sort_order),
      active = coalesce(p_active, active)
  where id = p_id;

  -- Rename cascades to ads: location is stored as "City, Region", so keep
  -- everything from the comma onwards and swap only the city name.
  -- (substr, not left: left() would return the old name *plus* the comma.)
  if v_old.name is distinct from v_name then
    update public.listings
    set location = v_name || substr(location, length(v_old.name) + 1)
    where left(location, length(v_old.name) + 2) = v_old.name || ', '
       or location = v_old.name;
  end if;

  insert into public.admin_audit_logs (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'city.update', 'city', p_id::text,
          jsonb_build_object(
            'name', v_name,
            'old_name', v_old.name,
            'active', coalesce(p_active, v_old.active),
            'renamed', v_old.name is distinct from v_name
          ));

  return jsonb_build_object('id', p_id, 'name', v_name);
end;
$$;

create or replace function public.admin_delete_city(p_id uuid)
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

  select name into v_name from public.cities where id = p_id;
  if not found then
    raise exception 'City not found';
  end if;

  if exists (
    select 1 from public.listings
    where left(location, length(v_name) + 2) = v_name || ', '
       or location = v_name
  ) then
    raise exception 'Ads still use "%": deactivate it instead of deleting', v_name;
  end if;

  delete from public.cities where id = p_id;

  insert into public.admin_audit_logs (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'city.delete', 'city', p_id::text,
          jsonb_build_object('name', v_name));
end;
$$;

-- A region cannot be removed while it still owns cities — same rule
-- 0012 applies to ads. Cascading would silently orphan every dropdown
-- entry that points at it, so deactivate instead.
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

  if exists (select 1 from public.cities where region_id = p_id) then
    raise exception 'Cities are listed under "%": remove them first, or deactivate the region', v_name;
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
-- 4. VERIFY — 37 regions untouched, cities seeded, RLS hidden:
--     select count(*) from public.regions;              -- 37
--     select count(*) from public.cities;               -- ~190
--     select r.name, count(*) from public.cities c
--       join public.regions r on r.id = c.region_id
--       group by r.name order by count(*) desc limit 5;
--     -- as anon: select count(*) from public.cities;   -- active only
-- ============================================================
