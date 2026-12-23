// Admin foundation test for the 0010_admin_foundation.sql powers:
//   roles + permissions → owner protection → staff RPCs → audit log.
//
// Requires SUPABASE_SERVICE_ROLE_KEY in .env.local (it bootstraps a
// throwaway owner, then cleans up) — SKIPs otherwise. Also SKIPs until
// RUN-THIS-IN-SUPABASE-3.sql has been run in the Supabase SQL Editor.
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
const probe = await anon.rpc("admin_me");
if (probe.error && /does not exist|could not find the function/i.test(probe.error.message)) {
  console.log(
    "  SKIP  run RUN-THIS-IN-SUPABASE-3.sql in the Supabase SQL Editor first",
  );
  process.exit(0);
}
check("admin_me() exists", !probe.error, probe.error?.message);

// --- 1. Three users sign up -----------------------------------------------
const signUp = async (label) => {
  const { data, error } = await anon.auth.signUp({
    email: `rbac-${label}-${stamp}@mailinator.com`,
    password: "TestPass123!",
  });
  return { session: data?.session, error };
};
const oAuth = await signUp("owner");
const sAuth = await signUp("staff");
const nAuth = await signUp("stranger");
check(
  "3 users signed up",
  !oAuth.error && !sAuth.error && !nAuth.error &&
    oAuth.session && sAuth.session && nAuth.session,
  (oAuth.error || sAuth.error || nAuth.error)?.message,
);

const withToken = (s) =>
  createClient(url, key, {
    global: { headers: { Authorization: `Bearer ${s.access_token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
const o = withToken(oAuth.session);
const s = withToken(sAuth.session);
const n = withToken(nAuth.session);
const svc = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const oId = oAuth.session.user.id;
const sId = sAuth.session.user.id;
const nId = nAuth.session.user.id;
const listingIds = [];

// --- 2. Bootstrap O as owner (trusted service-role path) -------------------
const { error: bootErr } = await svc
  .from("admin_staff")
  .insert({ user_id: oId, role: "owner", status: "active" });
check("O bootstrapped as owner", !bootErr, bootErr?.message);

// --- 3. Owner sees everything ----------------------------------------------
const oMe = (await o.rpc("admin_me")).data;
check(
  "owner gets role=owner + all permissions",
  oMe?.role === "owner" &&
    Array.isArray(oMe?.permissions) &&
    oMe.permissions.includes("staff.manage") &&
    oMe.permissions.includes("ads.approve") &&
    oMe.permissions.includes("payments.refund"),
  JSON.stringify(oMe),
);

// --- 4. Stranger has nothing -----------------------------------------------
const nMe = await n.rpc("admin_me");
check("stranger gets null from admin_me", !nMe.error && nMe.data === null,
  JSON.stringify(nMe.data ?? nMe.error?.message));
const nList = await n.rpc("admin_list_staff");
check("stranger sees no staff list", !nList.error && Array.isArray(nList.data) && nList.data.length === 0,
  JSON.stringify(nList.data ?? nList.error?.message));
const nSet = await n.rpc("admin_set_staff", {
  p_user_id: sId, p_role: "owner", p_status: "active",
});
check("stranger cannot change staff (denied)", !!nSet.error, "(expected error)");
const nLog = await n.rpc("log_admin_action", {
  p_action: "test", p_target_type: "test", p_target_id: null, p_details: null,
});
check("stranger cannot write audit log", !!nLog.error, "(expected error)");
const nAudit = await n.rpc("admin_audit_log");
check("stranger reads empty audit log", !nAudit.error && Array.isArray(nAudit.data) && nAudit.data.length === 0,
  JSON.stringify(nAudit.data ?? nAudit.error?.message));

// --- 5. Owner adds a moderator ---------------------------------------------
const addS = await o.rpc("admin_add_staff", {
  p_email: sAuth.session.user.email, p_role: "moderator",
});
check("owner adds S as moderator", !addS.error && addS.data?.user_id === sId,
  addS.error?.message ?? JSON.stringify(addS.data));

const sMe = (await s.rpc("admin_me")).data;
check(
  "moderator gets role=moderator + ads perms, no staff.manage",
  sMe?.role === "moderator" &&
    sMe.permissions.includes("ads.approve") &&
    sMe.permissions.includes("reports.resolve") &&
    !sMe.permissions.includes("staff.manage") &&
    !sMe.permissions.includes("payments.view"),
  JSON.stringify(sMe),
);
const sList = await s.rpc("admin_list_staff");
check("moderator cannot list staff", !sList.error && sList.data.length === 0,
  JSON.stringify(sList.data));
const sSet = await s.rpc("admin_set_staff", {
  p_user_id: nId, p_role: "owner", p_status: "active",
});
check("moderator cannot change staff (denied)", !!sSet.error, "(expected error)");

// --- 6. Owner manages staff -------------------------------------------------
const oList = (await o.rpc("admin_list_staff")).data;
const testRows = Array.isArray(oList)
  ? oList.filter((r) => r.user_id === oId || r.user_id === sId)
  : [];
check("owner sees both test staff rows", testRows.length === 2,
  JSON.stringify(oList?.map((r) => r.role)));

const selfSet = await o.rpc("admin_set_staff", {
  p_user_id: oId, p_role: "moderator", p_status: "active",
});
check("owner cannot change their own record", !!selfSet.error, "(expected error)");

const promote = await o.rpc("admin_set_staff", {
  p_user_id: sId, p_role: "owner", p_status: "active",
});
check("owner can promote S to owner", !promote.error, promote.error?.message);
const demote = await o.rpc("admin_set_staff", {
  p_user_id: sId, p_role: "moderator", p_status: "active",
});
check("owner can demote S back (2 owners existed)", !demote.error, demote.error?.message);

// --- 7. Suspension kills access --------------------------------------------
const suspend = await o.rpc("admin_set_staff", {
  p_user_id: sId, p_role: "moderator", p_status: "suspended",
});
check("owner suspends S", !suspend.error, suspend.error?.message);
const sMeSuspended = await s.rpc("admin_me");
check("suspended staff loses access (admin_me=null)",
  !sMeSuspended.error && sMeSuspended.data === null, JSON.stringify(sMeSuspended.data));
const restore = await o.rpc("admin_set_staff", {
  p_user_id: sId, p_role: "moderator", p_status: "active",
});
check("owner restores S", !restore.error, restore.error?.message);

// --- 8. Audit log: staff actions recorded, stranger sees nothing ------------
// (Filtered to this test's target — the production log holds real entries.)
const oAudit1 = (await o.rpc("admin_audit_log", { p_limit: 200 })).data;
check(
  "owner's audit log contains staff.add + staff.set for S",
  Array.isArray(oAudit1) &&
    oAudit1.some((r) => r.action === "staff.add" && r.target_id === sId) &&
    oAudit1.some((r) => r.action === "staff.set" && r.target_id === sId),
  JSON.stringify(oAudit1?.slice(0, 10).map((r) => r.action)),
);

// --- 9. Listing actions are audit-logged by trigger -------------------------
const { data: myAd, error: adErr } = await o
  .from("listings")
  .insert({
    user_id: oId,
    title: "TEST ONLY - rbac audit ad",
    description: "temporary rbac test ad",
    category: "Electronics",
    price: 500,
    location: "Lagos",
    status: "active",
  })
  .select("id, status")
  .single();
check("owner creates ad (goes live instantly)", !adErr && myAd?.status === "active",
  adErr?.message ?? `status=${myAd?.status}`);
if (myAd) listingIds.push(myAd.id);

const { error: hideErr } = await o
  .from("listings")
  .update({ status: "removed" })
  .eq("id", myAd.id);
const oAudit2 = (await o.rpc("admin_audit_log", { p_limit: 100 })).data;
check(
  "hiding an ad is recorded as listing.status",
  !hideErr && oAudit2.some((r) => r.action === "listing.status" && r.target_id === myAd.id),
  hideErr?.message ?? JSON.stringify(oAudit2?.map((r) => r.action)),
);

// Ordinary sellers editing their own ads are NOT audited.
const { data: nAd, error: nAdErr } = await n
  .from("listings")
  .insert({
    user_id: nId,
    title: "TEST ONLY - rbac stranger ad",
    description: "temporary rbac test ad",
    category: "Electronics",
    price: 250,
    location: "Abuja",
    status: "active",
  })
  .select("id, status")
  .single();
check("stranger creates ad (forced into review)", !nAdErr && nAd?.status === "pending",
  nAdErr?.message ?? `status=${nAd?.status}`);
if (nAd) listingIds.push(nAd.id);
await n.from("listings").update({ title: "TEST ONLY - edited" }).eq("id", nAd.id);
const nAudit2 = (await n.rpc("admin_audit_log", { p_limit: 100 })).data;
check(
  "stranger's own edit is not in the audit log",
  Array.isArray(nAudit2) && !nAudit2.some((r) => r.target_id === nAd.id),
  JSON.stringify(nAudit2),
);

// --- 10. Legacy admin_users members keep full access ------------------------
await svc.from("admin_users").insert({ user_id: nId });
const nMeLegacy = (await n.rpc("admin_me")).data;
check(
  "legacy admin_users member keeps full access",
  nMeLegacy?.role === "legacy_admin" && nMeLegacy.permissions.includes("staff.manage"),
  JSON.stringify(nMeLegacy),
);
await svc.from("admin_users").delete().eq("user_id", nId);

// --- 11. Owner removes staff, then cleanup ---------------------------------
const removeS = await o.rpc("admin_remove_staff", { p_user_id: sId });
check("owner removes S from staff", !removeS.error, removeS.error?.message);
const oListAfter = (await o.rpc("admin_list_staff")).data;
check("S is gone from the staff list",
  Array.isArray(oListAfter) && !oListAfter.some((r) => r.user_id === sId),
  JSON.stringify(oListAfter?.map((r) => r.role)));

// Cleanup: audit rows written by these throwaway users, their ads, their
// staff row and finally the throwaway accounts themselves.
const throwaway = [oId, sId, nId];
await svc.from("admin_audit_logs").delete().in("actor_id", throwaway);
await svc.from("listings").delete().in("id", listingIds);
await svc.from("admin_staff").delete().in("user_id", throwaway);
await o.auth.signOut();
await s.auth.signOut();
await n.auth.signOut();
for (const uid of throwaway) {
  await svc.auth.admin.deleteUser(uid).catch(() => {});
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
