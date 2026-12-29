// Stage 6 test for the 0014_cities.sql powers:
//   seeds -> public RLS (active rows only, no anon writes) -> permission
//   denials for ordinary users -> create / rename-cascade / delete guards /
//   region guard -> audit log.
//
// Requires SUPABASE_SERVICE_ROLE_KEY in .env.local (it bootstraps a
// throwaway owner, then cleans up) — SKIPs otherwise. Also SKIPs until
// RUN-THIS-IN-SUPABASE-7.sql has been run in the Supabase SQL Editor.
import { readFileSync } from "node:fs";

// Load .env.local (node doesn't read it automatically)
const env = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
for (const line of env.split(/\r?\n/)) {
  const m = line.match(/^([^#=]+)=(.*)$/);
  if (m) process.env[m[1].trim()] = m[2].trim();
}

if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
  console.log(
    "  SKIP  fill SUPABASE_SERVICE_ROLE_KEY in .env.local first (see LAUNCH.md — email setup)",
  );
  process.exit(0);
}

const { createClient } = await import("@supabase/supabase-js");

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

let pass = 0;
let fail = 0;
function check(name, ok, extra = "") {
  if (ok) {
    pass++;
    console.log(`  PASS  ${name}`);
  } else {
    fail++;
    console.log(`  FAIL  ${name} ${extra}`);
  }
}

const stamp = Date.now();
const anon = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// --- 0. Has the migration been run? ----------------------------------------
// PostgREST reports a missing table two different ways depending on whether
// its schema cache has been reloaded, so match both.
const probe = await anon.from("cities").select("id");
if (
  probe.error &&
  /does not exist|could not find the table|schema cache/i.test(probe.error.message)
) {
  console.log(
    "  SKIP  run RUN-THIS-IN-SUPABASE-7.sql in the Supabase SQL Editor first",
  );
  // Do not process.exit() straight after the probe: its socket is still
  // closing and force-quitting trips a libuv assertion on Windows
  // (UV_HANDLE_CLOSING -> exit code -1073740791). Let it settle first.
  await new Promise((r) => setTimeout(r, 250));
  process.exit(0);
}
check("cities table exists", !probe.error, probe.error?.message);

// --- 1. Two users sign up --------------------------------------------------
const signUp = async (label) => {
  const { data, error } = await anon.auth.signUp({
    email: `city-${label}-${stamp}@mailinator.com`,
    password: "TestPass123!",
  });
  return { session: data?.session, error };
};
const aAuth = await signUp("admin");
const tAuth = await signUp("user");
check(
  "2 users signed up",
  !aAuth.error && !tAuth.error && aAuth.session && tAuth.session,
  (aAuth.error || tAuth.error)?.message,
);

const withToken = (s) =>
  createClient(url, key, {
    global: { headers: { Authorization: `Bearer ${s.access_token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
const a = withToken(aAuth.session); // owner
const t = withToken(tAuth.session); // ordinary user
const svc = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const aId = aAuth.session.user.id;
const tId = tAuth.session.user.id;
const throwaway = [aId, tId];

// --- 2. Bootstrap A as owner (trusted service-role path) -------------------
const { error: bootErr } = await svc
  .from("admin_staff")
  .insert({ user_id: aId, role: "owner", status: "active" });
check("A bootstrapped as owner", !bootErr, bootErr?.message);

// --- 3. Seeds: every state got cities, all pointing at a real region -------
const cities = (await anon.from("cities").select("*")).data ?? [];
const regs = (await anon.from("regions").select("*")).data ?? [];
const regionIds = new Set(regs.map((r) => r.id));
const lagos = regs.find((r) => r.name === "Lagos");
const lagosCities = cities.filter((c) => c.region_id === lagos?.id);

check(
  "seeded cities present (>= 150)",
  cities.length >= 150,
  `got ${cities.length}`,
);
check(
  "Lagos has several cities",
  lagosCities.length >= 5,
  `got ${lagosCities.length}`,
);
// RUN-20 (Tony, 28 Dec): the two he named + the completion batch.
// SKIPs until RUN-THIS-IN-SUPABASE-20.sql has run.
const lagosNames = new Set(lagosCities.map((c) => c.name));
if (lagosNames.has("Bariga")) {
  check(
    "Somolu + Shomolu sit alongside Bariga (RUN-20)",
    lagosNames.has("Somolu") && lagosNames.has("Shomolu"),
    JSON.stringify([...lagosNames].filter((n) => /somolu|bariga/i.test(n))),
  );
  check(
    "Lagos list is complete (>= 30 areas)",
    lagosCities.length >= 30,
    `got ${lagosCities.length}`,
  );
} else {
  console.log("  SKIP  RUN-20 Lagos completion checks (run RUN-THIS-IN-SUPABASE-20.sql)");
}
check(
  "every city points at a real region",
  cities.length > 0 && cities.every((c) => regionIds.has(c.region_id)),
  JSON.stringify(cities.slice(0, 3)),
);

// --- 4. The public can read but never write --------------------------------
const anonWrite = await anon
  .from("cities")
  .insert({ region_id: lagos?.id, name: "HACKED CITY" });
check("anonymous cannot insert cities", !!anonWrite.error, "(expected error)");

// --- 5. A throwaway country/region so guards are tested safely -------------
const createdCountry = (
  await a.rpc("admin_save_country", {
    p_id: null, p_name: "TEST ONLY - Country", p_currency: "xyz",
    p_sort_order: 99, p_active: true,
  })
).data;
check("owner creates a country", !!createdCountry?.id, JSON.stringify(createdCountry));

const createdRegion = (
  await a.rpc("admin_save_region", {
    p_id: null, p_country_id: createdCountry?.id,
    p_name: "TEST ONLY - Testville", p_sort_order: 99, p_active: true,
  })
).data;
check("owner creates a region", !!createdRegion?.id, JSON.stringify(createdRegion));
const regionId = createdRegion?.id;

// --- 6. Owner creates a city, including a hidden one ------------------------
const createdCity = (
  await a.rpc("admin_save_city", {
    p_id: null, p_region_id: regionId,
    p_name: "TEST ONLY - Oldtown", p_sort_order: 1, p_active: true,
  })
).data;
check("owner creates a city", !!createdCity?.id, JSON.stringify(createdCity));
const cityId = createdCity?.id;

const hiddenCity = (
  await a.rpc("admin_save_city", {
    p_id: null, p_region_id: regionId,
    p_name: "TEST ONLY - Hidden", p_sort_order: 2, p_active: false,
  })
).data;
check("owner creates an inactive city", !!hiddenCity?.id, JSON.stringify(hiddenCity));

// --- 7. Ordinary users have no city powers ---------------------------------
const tSave = await t.rpc("admin_save_city", {
  p_id: null, p_region_id: regionId,
  p_name: "TEST ONLY - Sneaky", p_sort_order: 0, p_active: true,
});
check("ordinary user cannot save cities", !!tSave.error, "(expected error)");
const tDel = await t.rpc("admin_delete_city", { p_id: cityId });
check("ordinary user cannot delete cities", !!tDel.error, "(expected error)");

// --- 8. RLS: inactive cities are invisible to the public -------------------
const anonSees = (await anon.from("cities").select("id, name")).data ?? [];
check(
  "public sees active cities only",
  anonSees.some((c) => c.id === cityId) &&
    !anonSees.some((c) => c.id === hiddenCity?.id),
  `visible=${anonSees.some((c) => c.id === cityId)} hidden=${anonSees.some((c) => c.id === hiddenCity?.id)}`,
);
const staffSees = await svc
  .from("cities")
  .select("name, active")
  .eq("id", hiddenCity?.id)
  .maybeSingle();
check(
  "staff still see the inactive city",
  staffSees.data?.active === false,
  JSON.stringify(staffSees.data),
);
await svc.from("cities").update({ active: true }).eq("id", hiddenCity?.id);

// --- 9. An ordinary seller's ad: rename cascades ---------------------------
const { data: ad, error: adErr } = await t
  .from("listings")
  .insert({
    user_id: tId, title: "TEST ONLY - city ad",
    description: "stage 6 test ad", category: "Services",
    price: 50, location: "TEST ONLY - Oldtown, TEST ONLY - Testville",
    status: "active",
  })
  .select("id")
  .single();
check("user creates an ad in the new city", !adErr, adErr?.message);

await a.rpc("admin_save_city", {
  p_id: cityId, p_region_id: regionId,
  p_name: "TEST ONLY - Newtown", p_sort_order: 1, p_active: true,
});
let adRow = null;
if (ad) adRow = (await svc.from("listings").select("*").eq("id", ad.id)).data?.[0];
check(
  "renaming a city updates the ad location that uses it",
  adRow?.location === "TEST ONLY - Newtown, TEST ONLY - Testville",
  `ad location=${adRow?.location}`,
);

// --- 10. Delete guards: in-use items must be deactivated instead -----------
const delCity = await a.rpc("admin_delete_city", { p_id: cityId });
check(
  "cannot delete a city that ads still use",
  !!delCity.error && /deactivate/i.test(delCity.error.message),
  delCity.error?.message ?? "(no error)",
);

// Clear the ad's reference, then the city deletes cleanly.
if (ad) {
  await svc.from("listings").update({ location: "TEST ONLY - Testville" }).eq("id", ad.id);
}
const delCity2 = await a.rpc("admin_delete_city", { p_id: cityId });
check("city deletes once nothing uses it", !delCity2.error, delCity2.error?.message);

// A region that still owns cities cannot be removed.
const delRegion = await a.rpc("admin_delete_region", { p_id: regionId });
check(
  "cannot delete a region that still has cities",
  !!delRegion.error && /cities/i.test(delRegion.error.message),
  delRegion.error?.message ?? "(no error)",
);

// --- 11. Audit log recorded the city actions -------------------------------
const audit = (await a.rpc("admin_audit_log", { p_limit: 200 })).data;
check(
  "audit log holds city.create + city.update + city.delete",
  Array.isArray(audit) &&
    audit.some((r) => r.action === "city.create" && r.details?.name === "TEST ONLY - Oldtown") &&
    audit.some((r) => r.action === "city.update" && r.details?.renamed === true) &&
    audit.some((r) => r.action === "city.delete" && r.details?.name === "TEST ONLY - Newtown"),
  JSON.stringify(audit?.slice(0, 8).map((r) => r.action)),
);

// --- 12. Cleanup -----------------------------------------------------------
await svc.from("admin_audit_logs").delete().in("actor_id", throwaway);
if (ad) await svc.from("listings").delete().eq("id", ad.id);
await svc.from("admin_staff").delete().in("user_id", throwaway);
await svc.from("cities").delete().like("name", "TEST ONLY%");
await svc.from("regions").delete().like("name", "TEST ONLY%");
await svc.from("countries").delete().like("name", "TEST ONLY%");
for (const c of [a, t]) await c.auth.signOut();
for (const uid of throwaway) {
  await svc.auth.admin.deleteUser(uid).catch(() => {});
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
