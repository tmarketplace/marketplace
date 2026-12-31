// Admin ad-manager test for the 0009_admin_ads.sql powers:
//   privacy of admin_ads/admin_stats → admin bypass → delete/restore any ad
//   → revoke restores privacy → owners can still delete their own ads.
//
// Requires SUPABASE_SERVICE_ROLE_KEY in .env.local (it temporarily grants a
// throwaway user admin, then revokes it) — SKIPs otherwise.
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

// --- 1. Two users sign up ------------------------------------------------
const { data: aAuth, error: e1 } = await createClient(url, key).auth.signUp({
  email: `admin-a-${stamp}@mailinator.com`,
  password: "TestPass123!",
});
const { data: bAuth, error: e2 } = await createClient(url, key).auth.signUp({
  email: `admin-b-${stamp}@mailinator.com`,
  password: "TestPass123!",
});
check(
  "2 users signed up",
  !e1 && !e2 && aAuth?.user && bAuth?.user,
  (e1 || e2)?.message,
);

const a = aAuth.session;
const b = bAuth.session;
const aClient = createClient(url, key, {
  global: { headers: { Authorization: `Bearer ${a.access_token}` } },
});
const bClient = createClient(url, key, {
  global: { headers: { Authorization: `Bearer ${b.access_token}` } },
});
const svc = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function makeListing(client, userId, title) {
  const { data, error } = await client
    .from("listings")
    .insert({
      user_id: userId,
      title,
      description: "temporary admin test ad",
      category: "Electronics",
      price: 1000,
      location: "Lagos",
      status: "active",
    })
    .select("id, status")
    .single();
  return { data, error };
}

// --- 2. Before admin: A's ad must land in review -------------------------
const r1 = await makeListing(aClient, a.user.id, "TEST ONLY - admin test ad 1");
check("A created ad (forced into review)", !r1.error && r1.data?.status === "pending",
  `status=${r1.data?.status} ${r1.error?.message}`);

// --- 3. Non-admins see nothing through the admin RPCs --------------------
const bAds = await bClient.rpc("admin_ads");
check(
  "non-admin gets empty ad list",
  !bAds.error && Array.isArray(bAds.data) && bAds.data.length === 0,
  JSON.stringify(bAds.data ?? bAds.error?.message),
);
const bStats = await bClient.rpc("admin_stats");
check(
  "non-admin gets null stats",
  !bStats.error && bStats.data === null,
  JSON.stringify(bStats.data),
);

const r2 = await makeListing(bClient, b.user.id, "TEST ONLY - admin test ad 2");
check("B created ad", !r2.error && !!r2.data, r2.error?.message);

// --- 4. Grant A admin ----------------------------------------------------
const { error: grantErr } = await svc
  .from("admin_users")
  .insert({ user_id: a.user.id });
check("A granted admin", !grantErr, grantErr?.message);

// --- 5. Admin's own ad skips review --------------------------------------
const r3 = await makeListing(aClient, a.user.id, "TEST ONLY - admin test ad 3");
check(
  "admin's own ad goes live instantly",
  !r3.error && r3.data?.status === "active",
  `status=${r3.data?.status} ${r3.error?.message}`,
);

// --- 6. Admin sees every ad with owner identities ------------------------
const aAds = await aClient.rpc("admin_ads");
const rows = Array.isArray(aAds.data) ? aAds.data : [];
const row1 = rows.find((r) => r.id === r1.data.id);
const row2 = rows.find((r) => r.id === r2.data.id);
const row3 = rows.find((r) => r.id === r3.data.id);
check(
  "admin sees all ads (incl. other people's pending)",
  rows.length >= 3 && !!row1 && !!row2,
  `got ${rows.length} rows`,
);
check(
  "owner email attached to ads",
  row1?.owner_email === a.user.email && row2?.owner_email === b.user.email,
  `A=${row1?.owner_email} B=${row2?.owner_email}`,
);
check(
  "statuses visible (pending vs live)",
  row1?.status === "pending" && row3?.status === "active",
  `row1=${row1?.status} row3=${row3?.status}`,
);

// --- 7. Admin stats ------------------------------------------------------
const aStats = await aClient.rpc("admin_stats");
const s = aStats.data;
check(
  "admin stats include ads, pending, users",
  s &&
    s.ads_total >= 3 &&
    s.ads_pending >= 2 &&
    s.users >= 2 &&
    typeof s.reports_open === "number",
  JSON.stringify(s),
);

// --- 8. Admin can delete SOMEONE ELSE's ad -------------------------------
const delViaAdmin = await aClient.from("listings").delete().eq("id", r2.data.id);
const { data: gone } = await svc
  .from("listings")
  .select("id")
  .eq("id", r2.data.id);
check(
  "admin deletes another user's ad",
  !delViaAdmin.error && (gone?.length ?? 0) === 0,
  delViaAdmin.error?.message ?? `still present: ${gone?.length}`,
);

// --- 9. Non-admin still cannot delete other people's ads -----------------
// RLS filters the row out via the USING clause instead of raising, so
// PostgREST reports success having deleted nothing. The invariant is that
// the row survives, not that an error comes back.
const { error: bDelErr } = await bClient
  .from("listings")
  .delete()
  .eq("id", r3.data.id);
const { data: stillThere } = await svc
  .from("listings")
  .select("id")
  .eq("id", r3.data.id);
check(
  "stranger cannot delete someone else's ad",
  (stillThere?.length ?? 0) === 1,
  bDelErr?.message ?? `rows after attempt: ${stillThere?.length}`,
);

// --- 10. Admin can hide and restore --------------------------------------
const { error: hideErr } = await aClient
  .from("listings")
  .update({ status: "removed" })
  .eq("id", r3.data.id);
const { data: afterHide } = await svc
  .from("listings")
  .select("status")
  .eq("id", r3.data.id)
  .single();
check(
  "admin can hide any ad",
  !hideErr && afterHide?.status === "removed",
  hideErr?.message ?? `status=${afterHide?.status}`,
);

const { error: restoreErr } = await aClient
  .from("listings")
  .update({ status: "active" })
  .eq("id", r3.data.id);
const { data: afterRestore } = await svc
  .from("listings")
  .select("status")
  .eq("id", r3.data.id)
  .single();
check(
  "admin can restore a hidden ad (bypasses re-review)",
  !restoreErr && afterRestore?.status === "active",
  restoreErr?.message ?? `status=${afterRestore?.status}`,
);

// --- 11. Revoke admin → privacy returns ----------------------------------
await svc.from("admin_users").delete().eq("user_id", a.user.id);
const afterAds = await aClient.rpc("admin_ads");
const afterStats = await aClient.rpc("admin_stats");
check(
  "revoked admin sees nothing again",
  Array.isArray(afterAds.data) && afterAds.data.length === 0 && afterStats.data === null,
  JSON.stringify(afterAds.data ?? afterStats.data),
);

// --- 12. Owners can still delete their own ads ---------------------------
const { error: ownDel } = await aClient
  .from("listings")
  .delete()
  .eq("id", r1.data.id);
check("owner can still delete own ad", !ownDel, ownDel?.message);

// --- Cleanup -------------------------------------------------------------
await svc.from("listings").delete().in("id", [r3.data.id]);
// Audit rows this test triggered (0010 logs admin status changes)
await svc.from("admin_audit_logs").delete().in("actor_id", [a.user.id, b.user.id]);
await aClient.auth.signOut();
await bClient.auth.signOut();
// The accounts too — otherwise they pile up on Admin > Users
for (const uid of [a.user.id, b.user.id])
  await svc.auth.admin.deleteUser(uid).catch(() => {});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
