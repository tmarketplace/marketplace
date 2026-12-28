// C1/C3 test for the featured-first ordering (0016), the public Pro
// check (0015) and the Top Ad ordering (0018):
//   computed column exists -> two throwaway ads -> plain order while both
//   are unfeatured -> grant a boost -> featured ad jumps to the top ->
//   is_pro_seller flips after a grant -> an EXPIRED boost drops back out
//   of the top slot (the whole point of the computed column) -> Top Ad
//   ranks above normal ads but below Featured -> cleanup.
//
// Requires SUPABASE_SERVICE_ROLE_KEY in .env.local (throwaway owner,
// cleaned up) — SKIPs otherwise, and SKIPs until
// RUN-THIS-IN-SUPABASE-9.sql has been run (the Top Ad section additionally
// SKIPs until RUN-THIS-IN-SUPABASE-11.sql has run). Assumes launch-state
// pricing (every fee ₦0, allowance unlimited), like the rest of the suite.
import { readFileSync } from "node:fs";

// Load .env.local (node doesn't read it automatically)
const env = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
for (const line of env.split(/\r?\n/)) {
  const m = line.match(/^([^#=]+)=(.*)$/);
  if (m) process.env[m[1].trim()] = m[2].trim();
}

if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
  console.log("  SKIP  fill SUPABASE_SERVICE_ROLE_KEY in .env.local first");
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
const svc = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// --- 0. Has 0016 been run? --------------------------------------------------
const probe = await anon
  .from("listings")
  .select("id, listings_featured_rank")
  .limit(1);
if (
  probe.error &&
  /listings_featured_rank/i.test(probe.error.message)
) {
  console.log(
    "  SKIP  run RUN-THIS-IN-SUPABASE-9.sql in the Supabase SQL Editor first",
  );
  await new Promise((r) => setTimeout(r, 250));
  process.exit(0);
}
check("computed column listings_featured_rank exists", !probe.error,
  probe.error?.message);

// --- 1. Throwaway owner + two ads (featured one is OLDER) -------------------
const { data: signup, error: signupErr } = await anon.auth.signUp({
  email: `featured-${stamp}@mailinator.com`,
  password: "TestPass123!",
});
check("throwaway owner signed up", !signupErr && !!signup?.session,
  signupErr?.message);
const ownerId = signup?.session?.user?.id;

const { data: catRow } = await anon
  .from("categories")
  .select("name")
  .eq("post_fee_kobo", 0)
  .limit(1)
  .maybeSingle();
const category = catRow?.name;
check("free category found", !!category, "no post_fee_kobo=0 category");

const older = new Date(Date.now() - 60_000).toISOString();
const newer = new Date().toISOString();
const { data: ads, error: adErr } = await svc.from("listings").insert([
  {
    user_id: ownerId,
    title: "Featured test ad",
    description: "throwaway",
    price: 1000,
    category,
    location: "Lagos, Lagos",
    status: "active",
    created_at: older,
  },
  {
    user_id: ownerId,
    title: "Control test ad",
    description: "throwaway",
    price: 2000,
    category,
    location: "Lagos, Lagos",
    status: "active",
    created_at: newer,
  },
]).select("id, title");
check("two ads inserted", !adErr && ads?.length === 2, adErr?.message);
const adFeatured = ads?.find((a) => a.title === "Featured test ad")?.id;
const adControl = ads?.find((a) => a.title === "Control test ad")?.id;

// Ordered pair via the computed column (only our two rows).
const orderIds = async () => {
  const { data, error } = await anon
    .from("listings")
    .select("id, listings_featured_rank")
    .in("id", [adFeatured, adControl])
    .order("listings_featured_rank", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) return { error, ids: [] };
  return { error: null, ids: data.map((r) => r.id), rows: data };
};

// --- 2. Before any boost: both rank 0 → newest first ------------------------
let o = await orderIds();
check(
  "unfeatured: plain newest-first (control on top)",
  !o.error && o.ids[0] === adControl,
  o.error?.message ?? JSON.stringify(o.ids),
);

// --- 3. Grant the boost → the OLDER ad jumps to the top ---------------------
const { error: grantErr } = await svc.rpc("admin_grant_entitlement", {
  p_user_id: ownerId,
  p_kind: "featured_ad",
  p_days: 30,
  p_listing_id: adFeatured,
});
check("boost granted", !grantErr, grantErr?.message);

o = await orderIds();
check(
  "featured ad sorts first despite being older",
  !o.error && o.ids[0] === adFeatured,
  o.error?.message ?? JSON.stringify(o.ids),
);
check(
  "rank values are 1 (featured) / 0 (control)",
  o.rows?.find((r) => r.id === adFeatured)?.listings_featured_rank === 1 &&
    o.rows?.find((r) => r.id === adControl)?.listings_featured_rank === 0,
  JSON.stringify(o.rows),
);

const { data: featuredRow } = await anon
  .from("listings")
  .select("featured_until")
  .eq("id", adFeatured)
  .maybeSingle();
check(
  "featured_until set in the future",
  !!featuredRow?.featured_until &&
    new Date(featuredRow.featured_until) > new Date(),
  JSON.stringify(featuredRow),
);

// --- 4. Public Pro check (0015) ---------------------------------------------
const proBefore = await anon.rpc("is_pro_seller", { p_user_id: ownerId });
check("is_pro_seller false before grant", proBefore.data === false,
  JSON.stringify(proBefore));
const { error: proErr } = await svc.rpc("admin_grant_entitlement", {
  p_user_id: ownerId,
  p_kind: "pro_seller",
  p_days: 30,
});
check("pro granted", !proErr, proErr?.message);
const proAfter = await anon.rpc("is_pro_seller", { p_user_id: ownerId });
check("is_pro_seller true after grant", proAfter.data === true,
  JSON.stringify(proAfter));

// --- 5. Expired boost drops back out of the top slot -------------------------
await svc
  .from("listings")
  .update({ featured_until: new Date(Date.now() - 1000).toISOString() })
  .eq("id", adFeatured);
o = await orderIds();
check(
  "expired boost: control back on top (live-only ordering)",
  !o.error && o.ids[0] === adControl,
  o.error?.message ?? JSON.stringify(o.ids),
);

// --- 5b. Top Ad ordering (0018): top > normal, featured > top ---------------
// Probe for the second computed column; a pre-RUN-11 database doesn't
// have listings_top_rank yet, which is our skip signal.
const topProbe = await anon
  .from("listings")
  .select("id, listings_top_rank")
  .limit(1);
if (topProbe.error && /listings_top_rank/i.test(topProbe.error.message)) {
  console.log("  SKIP  top-ad ordering (run RUN-THIS-IN-SUPABASE-11.sql)");
} else {
  const orderIdsFull = async () => {
    const { data, error } = await anon
      .from("listings")
      .select("id, listings_featured_rank, listings_top_rank")
      .in("id", [adFeatured, adControl])
      .order("listings_featured_rank", { ascending: false })
      .order("listings_top_rank", { ascending: false })
      .order("created_at", { ascending: false });
    if (error) return { error, ids: [], rows: [] };
    return { error: null, ids: data.map((r) => r.id), rows: data };
  };

  // a Top Ad alone lifts the OLDER ad above the newer plain control.
  const { error: topErr } = await svc.rpc("admin_grant_entitlement", {
    p_user_id: ownerId,
    p_kind: "top_ad",
    p_days: 14,
    p_listing_id: adFeatured,
  });
  check("top boost granted", !topErr, topErr?.message);
  let t = await orderIdsFull();
  check(
    "top-boosted ad sorts above the plain control",
    !t.error && t.ids[0] === adFeatured,
    t.error?.message ?? JSON.stringify(t.ids),
  );
  check(
    "top rank values are 0 / 1 as expected",
    t.rows?.find((r) => r.id === adFeatured)?.listings_top_rank === 1 &&
      t.rows?.find((r) => r.id === adControl)?.listings_top_rank === 0,
    JSON.stringify(t.rows),
  );

  // Featured (live) outranks Top: give the control a top boost too, then
  // re-feature the older ad — featured-first ordering must still win.
  await svc.rpc("admin_grant_entitlement", {
    p_user_id: ownerId,
    p_kind: "top_ad",
    p_days: 14,
    p_listing_id: adControl,
  });
  await svc.rpc("admin_grant_entitlement", {
    p_user_id: ownerId,
    p_kind: "featured_ad",
    p_days: 30,
    p_listing_id: adFeatured,
  });
  t = await orderIdsFull();
  check(
    "featured beats top when both are live",
    !t.error && t.ids[0] === adFeatured && t.ids[1] === adControl,
    t.error?.message ?? JSON.stringify(t.ids),
  );

  // Clear both boosts so §6's expired-feature check keeps its meaning.
  await svc.from("listings").update({
    featured_until: new Date(Date.now() - 1000).toISOString(),
    top_until: null,
  }).in("id", [adFeatured, adControl]);
}

// --- 6. Cleanup --------------------------------------------------------------
try {
  await svc.from("listings").delete().in("id", [adFeatured, adControl]);
  await svc.from("admin_audit_logs").delete().eq("target_id", ownerId);
  await svc.from("admin_staff").delete().eq("user_id", ownerId);
  if (ownerId) await svc.auth.admin.deleteUser(ownerId).catch(() => {});
} catch {
  /* best effort — cascade covers the rest */
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
