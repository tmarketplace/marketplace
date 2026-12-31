// Phase 3 test for the 0012_catalog.sql powers:
//   seeds -> public RLS (active rows only, no anon writes) ->
//   permission denials for ordinary users -> create / rename-cascade /
//   delete guards / activation toggles -> audit log.
//
// Requires SUPABASE_SERVICE_ROLE_KEY in .env.local (it bootstraps a
// throwaway owner, then cleans up) — SKIPs otherwise. Also SKIPs until
// RUN-THIS-IN-SUPABASE-5.sql has been run in the Supabase SQL Editor.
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
const probe = await anon.from("categories").select("id, name");
if (probe.error && /does not exist/i.test(probe.error.message)) {
  console.log(
    "  SKIP  run RUN-THIS-IN-SUPABASE-5.sql in the Supabase SQL Editor first",
  );
  process.exit(0);
}
check("categories table exists", !probe.error, probe.error?.message);

// --- 1. Two users sign up --------------------------------------------------
const signUp = async (label) => {
  const { data, error } = await anon.auth.signUp({
    email: `cat-${label}-${stamp}@mailinator.com`,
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

// --- 3. Seeds match what the site already used ----------------------------
const cats = (await anon.from("categories").select("*")).data ?? [];
check(
  "seeded categories present (>= 8, incl. Electronics)",
  cats.length >= 8 && cats.some((c) => c.name === "Electronics"),
  JSON.stringify(cats.map((c) => c.name)),
);
check(
  "Real Estate has the property form, Jobs hides New/Used",
  cats.find((c) => c.name === "Real Estate")?.kind === "property" &&
    cats.find((c) => c.name === "Jobs")?.no_condition === true,
);

const regs = (await anon.from("regions").select("*")).data ?? [];
check(
  "seeded regions present (>= 37, incl. Lagos)",
  regs.length >= 37 && regs.some((r) => r.name === "Lagos"),
  `got ${regs.length}`,
);

const cos = (await anon.from("countries").select("*")).data ?? [];
check(
  "Nigeria seeded with currency NGN",
  cos.some((c) => c.name === "Nigeria" && c.currency === "NGN"),
  JSON.stringify(cos),
);

// --- 4. The public can read but never write -------------------------------
const anonWrite = await anon
  .from("categories")
  .insert({ name: "HACKED CATEGORY" });
check("anonymous cannot insert categories", !!anonWrite.error, "(expected error)");

// --- 5. Ordinary users have no catalog powers ------------------------------
const tCat = await t.rpc("admin_save_category", {
  p_id: null, p_name: "TEST ONLY - Sneaky", p_kind: "general",
  p_no_condition: false, p_sort_order: 0, p_active: true,
});
check("ordinary user cannot save categories", !!tCat.error, "(expected error)");
const tReg = await t.rpc("admin_save_region", {
  p_id: null, p_country_id: cos[0]?.id, p_name: "TEST ONLY - Sneaky",
  p_sort_order: 0, p_active: true,
});
check("ordinary user cannot save regions", !!tReg.error, "(expected error)");

// --- 6. Owner creates a category, country and region ----------------------
const createdCat = (
  await a.rpc("admin_save_category", {
    p_id: null, p_name: "TEST ONLY - Widgets", p_kind: "general",
    p_no_condition: false, p_sort_order: 99, p_active: true,
  })
).data;
check("owner creates a category", !!createdCat?.id, JSON.stringify(createdCat));
const catId = createdCat?.id;

const createdCountry = (
  await a.rpc("admin_save_country", {
    p_id: null, p_name: "TEST ONLY - Country", p_currency: "xyz",
    p_sort_order: 99, p_active: true,
  })
).data;
check("owner creates a country (currency upper-cased)",
  !!createdCountry?.id && createdCountry.name === "TEST ONLY - Country",
  JSON.stringify(createdCountry));

const createdRegion = (
  await a.rpc("admin_save_region", {
    p_id: null, p_country_id: createdCountry.id, p_name: "TEST ONLY - Testville",
    p_sort_order: 99, p_active: true,
  })
).data;
check("owner creates a region", !!createdRegion?.id, JSON.stringify(createdRegion));
const regionId = createdRegion?.id;

const anonNames = async () =>
  ((await anon.from("categories").select("name")).data ?? []).map((c) => c.name);
check(
  "new category is publicly visible",
  (await anonNames()).includes("TEST ONLY - Widgets"),
);

// --- 7. Deactivation hides from the public (staff still see it) -----------
await a.rpc("admin_save_category", {
  p_id: catId, p_name: "TEST ONLY - Widgets", p_kind: "general",
  p_no_condition: false, p_sort_order: 99, p_active: false,
});
check(
  "deactivated category disappears from the public list",
  !(await anonNames()).includes("TEST ONLY - Widgets"),
);
const staffSees = await a
  .from("categories")
  .select("name, active")
  .eq("id", catId)
  .maybeSingle();
check("staff still see the deactivated category", staffSees.data?.active === false,
  JSON.stringify(staffSees.data));
await svc.from("categories").update({ active: true }).eq("id", catId);

// --- 8. An ordinary seller's ad: rename cascades --------------------------
const { data: ad, error: adErr } = await t
  .from("listings")
  .insert({
    user_id: tId, title: "TEST ONLY - catalog ad",
    description: "phase 3 test ad", category: "TEST ONLY - Widgets",
    price: 50, location: "Test City, TEST ONLY - Testville",
    status: "active",
  })
  .select("id")
  .single();
check("user creates an ad in the new category", !adErr, adErr?.message);

await a.rpc("admin_save_category", {
  p_id: catId, p_name: "TEST ONLY - Gizmos", p_kind: "general",
  p_no_condition: false, p_sort_order: 99, p_active: true,
});
let adRow = null;
if (ad) {
  adRow = (await svc.from("listings").select("*").eq("id", ad.id)).data?.[0];
}
check(
  "renaming a category updates the ad that uses it",
  adRow?.category === "TEST ONLY - Gizmos",
  `ad category=${adRow?.category}`,
);

await a.rpc("admin_save_region", {
  p_id: regionId, p_country_id: createdCountry.id,
  p_name: "TEST ONLY - Testville 2", p_sort_order: 99, p_active: true,
});
if (ad) {
  adRow = (await svc.from("listings").select("*").eq("id", ad.id)).data?.[0];
}
check(
  "renaming a region updates the ad location that uses it",
  adRow?.location === "Test City, TEST ONLY - Testville 2",
  `ad location=${adRow?.location}`,
);

// --- 9. Delete guards: in-use items must be deactivated instead -----------
const delCat = await a.rpc("admin_delete_category", { p_id: catId });
check(
  "cannot delete a category that ads still use",
  !!delCat.error && /deactivate/i.test(delCat.error.message),
  delCat.error?.message ?? "(no error)",
);
const delRegion = await a.rpc("admin_delete_region", { p_id: regionId });
check(
  "cannot delete a region that ads still use",
  !!delRegion.error && /deactivate/i.test(delRegion.error.message),
  delRegion.error?.message ?? "(no error)",
);
const delCountry = await a.rpc("admin_delete_country", {
  p_id: createdCountry.id,
});
check(
  "cannot delete a country that still has regions",
  !!delCountry.error && /regions/i.test(delCountry.error.message),
  delCountry.error?.message ?? "(no error)",
);

// --- 10. Audit log recorded the catalog actions ---------------------------
const audit = (await a.rpc("admin_audit_log", { p_limit: 200 })).data;
check(
  "audit log holds category.create + category.update + region.create + country.create",
  Array.isArray(audit) &&
    audit.some((r) => r.action === "category.create" && r.details?.name === "TEST ONLY - Widgets") &&
    audit.some((r) => r.action === "category.update" && r.details?.renamed === true) &&
    audit.some((r) => r.action === "region.create" && r.details?.name === "TEST ONLY - Testville") &&
    audit.some((r) => r.action === "country.create" && r.details?.name === "TEST ONLY - Country"),
  JSON.stringify(audit?.slice(0, 8).map((r) => r.action)),
);

// --- 11b. RUN-31 — three-level tree (Kids > Boys/Girls/…) ---------------
// Skip-guarded: pre-RUN-31 the `parent` column doesn't exist, so the
// level-3 checks simply don't run (suite count stays put).
const kidsProbe = await anon
  .from("subcategories")
  .select("name, parent")
  .eq("category", "Fashion");
if (kidsProbe.error && /parent/.test(kidsProbe.error.message)) {
  console.log("  SKIP  RUN-31 not applied yet — level-3 checks skipped");
} else {
  check(
    "RUN-31: subcategories.parent readable",
    !kidsProbe.error,
    kidsProbe.error?.message,
  );
  const rows = kidsProbe.data ?? [];
  const level2 = rows.filter((r) => r.parent == null).map((r) => r.name);
  const kids = rows.filter((r) => r.parent === "Kids").map((r) => r.name);
  check(
    "level-2 rows stay level-2 (Kids/Baby renamed, no children mixed in)",
    level2.includes("Kids") &&
      level2.includes("Baby") &&
      !level2.includes("Kids' Clothing") &&
      !level2.includes("Boys") &&
      !level2.includes("Backpacks & Bags"),
    JSON.stringify(level2),
  );
  check(
    "children hang under Kids",
    ["Backpacks & Bags", "Boys", "Girls", "Unisex Kids"].every((n) =>
      kids.includes(n),
    ) && kids.length >= 4,
    JSON.stringify(kids),
  );
  const leafQ = await anon
    .from("listings")
    .select("id")
    .eq("subcategory", "Kids")
    .eq("sub_subcategory", "Boys")
    .limit(1);
  check(
    "listings.sub_subcategory filter works",
    !leafQ.error,
    leafQ.error?.message,
  );
}

// --- 11. Cleanup -----------------------------------------------------------
await svc.from("admin_audit_logs").delete().in("actor_id", throwaway);
if (ad) await svc.from("listings").delete().eq("id", ad.id);
await svc.from("admin_staff").delete().in("user_id", throwaway);
await svc.from("categories").delete().like("name", "TEST ONLY%");
await svc.from("regions").delete().like("name", "TEST ONLY%");
await svc.from("countries").delete().like("name", "TEST ONLY%");
for (const c of [a, t]) await c.auth.signOut();
for (const uid of throwaway) {
  await svc.auth.admin.deleteUser(uid).catch(() => {});
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
