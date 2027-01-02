-- RUN-35 - official-store bulk publish (Tonlists Direct CSV importer)
-- (Tony, 1 Jan 2027)
--
--   1. Amends moderate_listing() with a SCOPED exemption: when the
--      transaction-local GUC app.bulk_publish = 'on' AND the row owner
--      is an official store, the trigger leaves the row alone. The GUC
--      is only ever set inside bulk_publish_listings(), and the owner
--      is re-checked here too, so the anti-spam control is unchanged for
--      every normal insert/update and for every non-official account.
--   2. bulk_publish_listings(p_rows jsonb) - inserts 1..200 rows as the
--      signed-in official store, forces user_id = auth.uid() and
--      status = 'active', validates required fields, returns the rows.
--
-- Additive + idempotent, safe to re-run.
-- ============================================================

-- 1. Scoped exemption in the existing anti-spam trigger.
create or replace function public.moderate_listing()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  changed boolean;
begin
  -- RUN-35: the bulk-publish RPC sets this for its own transaction only.
  -- Re-check the owner here too, so a leaked GUC still cannot publish a
  -- row that belongs to anyone who isn't a Tonlists Direct store.
  if current_setting('app.bulk_publish', true) = 'on'
     and exists (
       select 1 from public.profiles p
       where p.id = new.user_id
         and p.is_official_store is true
     )
  then
    return new;
  end if;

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

-- 2. Bulk publish RPC (official store only).
create or replace function public.bulk_publish_listings(p_rows jsonb)
returns setof public.listings
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_official boolean;
  v_row jsonb;
  v_ids uuid[] := '{}';
  v_id uuid;
  v_n int;
  v_idx int := 0;
  v_title text;
  v_desc text;
  v_price numeric;
  v_cat text;
  v_loc text;
  v_sub text;
  v_cond text;
  v_ptype text;
  v_imgs text[];
  v_img text;
begin
  if v_uid is null then
    raise exception 'You must be signed in.';
  end if;

  select p.is_official_store into v_official
    from public.profiles p where p.id = v_uid;
  if coalesce(v_official, false) <> true then
    raise exception 'Bulk upload is for Tonlists Direct stores only.';
  end if;

  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Expected an array of rows.';
  end if;
  v_n := jsonb_array_length(p_rows);
  if v_n < 1 or v_n > 200 then
    raise exception 'Send between 1 and 200 rows at a time (got %).', v_n;
  end if;

  -- Activate the scoped trigger exemption for this transaction only.
  perform set_config('app.bulk_publish', 'on', true);

  for v_row in select * from jsonb_array_elements(p_rows)
  loop
    v_idx := v_idx + 1;

    v_title := left(btrim(coalesce(v_row->>'title', '')), 300);
    if char_length(v_title) < 3 then
      raise exception 'Row %: title must be at least 3 characters.', v_idx;
    end if;

    v_desc := left(coalesce(v_row->>'description', ''), 10000);

    v_price := nullif(btrim(coalesce(v_row->>'price', '')), '')::numeric;
    if v_price is null or v_price <= 0 then
      raise exception 'Row %: price must be a positive number (in kobo).', v_idx;
    end if;

    v_cat := btrim(coalesce(v_row->>'category', ''));
    if v_cat = '' then
      raise exception 'Row %: category is required.', v_idx;
    end if;

    v_loc := left(btrim(coalesce(v_row->>'location', '')), 200);
    if v_loc = '' then
      raise exception 'Row %: location (city, state) is required.', v_idx;
    end if;

    v_sub := nullif(left(btrim(coalesce(v_row->>'subcategory', '')), 200), '');

    v_cond := nullif(lower(btrim(coalesce(v_row->>'condition', ''))), '');
    if v_cond is not null and v_cond not in ('brand_new', 'foreign_used', 'locally_used') then
      raise exception 'Row %: condition must be brand_new, foreign_used, or locally_used.', v_idx;
    end if;

    v_ptype := lower(btrim(coalesce(v_row->>'price_type', 'negotiable')));
    if v_ptype not in ('negotiable', 'fixed') then
      raise exception 'Row %: price_type must be negotiable or fixed.', v_idx;
    end if;

    v_imgs := null;
    if jsonb_typeof(v_row->'image_paths') = 'array' then
      if jsonb_array_length(v_row->'image_paths') > 12 then
        raise exception 'Row %: at most 12 images are allowed.', v_idx;
      end if;
      select coalesce(array_agg(val), '{}')
        into v_imgs
      from jsonb_array_elements_text(v_row->'image_paths') as t(val)
      where btrim(val) <> '';
      if coalesce(array_length(v_imgs, 1), 0) = 0 then
        v_imgs := null;
      end if;
      if v_imgs is not null then
        foreach v_img in array v_imgs loop
          if char_length(v_img) > 2000 then
            raise exception 'Row %: image URL is too long.', v_idx;
          end if;
        end loop;
      end if;
    end if;

    insert into public.listings (
      user_id,
      title,
      description,
      price,
      category,
      location,
      image_path,
      image_paths,
      condition,
      deal_type,
      subcategory,
      price_type,
      status
    ) values (
      v_uid,
      v_title,
      v_desc,
      v_price,
      v_cat,
      v_loc,
      case when v_imgs is not null then v_imgs[1] else null end,
      v_imgs,
      v_cond,
      'sale',
      v_sub,
      v_ptype,
      'active'
    )
    returning id into v_id;

    v_ids := v_ids || v_id;
  end loop;

  return query
    select l.*
    from public.listings l
    where l.id = any (v_ids)
    order by l.created_at desc;
end;
$$;

grant execute on function public.bulk_publish_listings(jsonb) to authenticated, anon;

notify pgrst, 'reload schema';
