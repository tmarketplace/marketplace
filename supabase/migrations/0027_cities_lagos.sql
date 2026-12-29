-- ============================================================
-- RUN-20 — city list completion (Tony, 28 Dec): the dropdown was
--          missing Lagos areas people actually search for —
--          he named Somolu and Bariga.
--
-- Additive + idempotent (on conflict do nothing), same shape as
-- 0014_cities.sql. New rows sort AFTER the original seed (+100)
-- so the existing Lagos ordering is untouched. Lagos goes from
-- 14 to 37 entries: every LGA plus the districts people post from.
-- ============================================================

insert into public.cities (region_id, name, sort_order)
select x.region_id, x.city, x.ord
from (
  select r.id as region_id,
         v.city,
         row_number() over (partition by r.id order by v.city) + 100 as ord
  from public.regions r
  join public.countries c on c.id = r.country_id
  cross join (values
    ('Lagos','Akoka'), ('Lagos','Alimosho'), ('Lagos','Amuwo-Odofin'),
    ('Lagos','Apapa'), ('Lagos','Bariga'), ('Lagos','Berger'),
    ('Lagos','Egbeda'), ('Lagos','Ejigbo'), ('Lagos','Gbagada'),
    ('Lagos','Ibeju-Lekki'), ('Lagos','Ifako-Ijaiye'), ('Lagos','Ikoyi'),
    ('Lagos','Ilupeju'), ('Lagos','Ipaja'), ('Lagos','Iyana-Ipaja'),
    ('Lagos','Kosofe'), ('Lagos','Lagos Mainland'), ('Lagos','Maryland'),
    ('Lagos','Ogba'), ('Lagos','Ojota'), ('Lagos','Oshodi-Isolo'),
    ('Lagos','Shomolu'), ('Lagos','Somolu')
  ) as v(state, city)
  where c.name = 'Nigeria' and r.name = v.state
) x
on conflict (region_id, name) do nothing;
