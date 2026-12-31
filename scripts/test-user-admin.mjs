// Phase 2 test for the 0011_user_admin.sql powers:
//   user management RPCs → suspension lockout → self-verify block →
//   granular ad permissions (moderator can approve but not delete) →
//   owner protection → audit log.
//
// Requires SUPABASE_SERVICE_ROLE_KEY in .env.local (it bootstraps a
// throwaway owner, then cleans up) — SKIPs otherwise. Also SKIPs until
// RUN-THIS-IN-SUPABASE-4.sql has been run in the Supabase SQL Editor.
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
const probe = await anon.rpc("admin_list_users");
if (
  probe.error &&
  /does not exist|could not find the function/i.test(probe.error.message)
) {
  console.log(
    "  SKIP  run RUN-THIS-IN-SUPABASE-4.sql in the Supabase SQL Editor first",
  );
  process.exit(0);
}
check("admin_list_users() exists", !probe.error, probe.error?.message);

// --- 1. Five users sign up -------------------------------------------------
const signUp = async (label) => {
  const { data, error } = await anon.auth.signUp({
    email: `uadm-${label}-${stamp}@mailinator.com`,
    password: "TestPass123!",
  });
  return { session: data?.session, error };
};
const aAuth = await signUp("admin");
const tAuth = await signUp("target");
const mAuth = await signUp("mod");
const nAuth = await signUp("stranger");
const fAuth = await signUp("finance");
check(
  "5 users signed up",
  !aAuth.error && !tAuth.error && !mAuth.error && !nAuth.error && !fAuth.error &&
    aAuth.session && tAuth.session && mAuth.session && nAuth.session && fAuth.session,
  (aAuth.error || tAuth.error || mAuth.error || nAuth.error || fAuth.error)?.message,
);

const withToken = (s) =>
  createClient(url, key, {
    global: { headers: { Authorization: `Bearer ${s.access_token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
const a = withToken(aAuth.session); // owner
const t = withToken(tAuth.session); // target account
const m = withToken(mAuth.session); // future moderator
const n = withToken(nAuth.session); // stranger
const f = withToken(fAuth.session); // future finance
const svc = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const aId = aAuth.session.user.id;
const tId = tAuth.session.user.id;
const mId = mAuth.session.user.id;
const nId = nAuth.session.user.id;
const fId = fAuth.session.user.id;
const throwaway = [aId, tId, mId, nId, fId];
const listingIds = [];

// --- 2. Bootstrap A as owner (trusted service-role path) -------------------
const { error: bootErr } = await svc
  .from("admin_staff")
  .insert({ user_id: aId, role: "owner", status: "active" });
check("A bootstrapped as owner", !bootErr, bootErr?.message);

// --- 3. Strangers have no user-management powers ---------------------------
const nList = await n.rpc("admin_list_users");
check("stranger sees no users", !nList.error && Array.isArray(nList.data) && nList.data.length === 0,
  JSON.stringify(nList.data ?? nList.error?.message));
const nSet = await n.rpc("admin_set_user_status", {
  p_user_id: tId, p_status: "suspended", p_reason: null,
});
check("stranger cannot suspend (denied)", !!nSet.error, "(expected error)");
const nVerify = await n.rpc("admin_verify_user", {
  p_user_id: tId, p_verified: true,
});
check("stranger cannot verify (denied)", !!nVerify.error, "(expected error)");

// --- 4. Owner finds the target account -------------------------------------
const found = (await a.rpc("admin_list_users", {
  p_search: tAuth.session.user.email, p_limit: 10,
})).data;
check(
  "owner finds target by email (active, unverified, 0 ads)",
  Array.isArray(found) && found.length === 1 && found[0].id === tId &&
    found[0].status === "active" && found[0].verified === false && found[0].ads === 0,
  JSON.stringify(found),
);

// --- 5. Target posts an ad (goes to review) --------------------------------
const { data: ad1, error: ad1Err } = await t
  .from("listings")
  .insert({
    user_id: tId, title: "TEST ONLY - uadm ad one",
    description: "temporary phase-2 test ad", category: "Electronics",
    price: 100, location: "Lagos", status: "active",
  })
  .select("id, status")
  .single();
check("target creates ad (queued for review)", !ad1Err && ad1?.status === "pending",
  ad1Err?.message ?? `status=${ad1?.status}`);
if (ad1) listingIds.push(ad1.id);

// --- 6. Suspension locks the account out -----------------------------------
const susp = await a.rpc("admin_set_user_status", {
  p_user_id: tId, p_status: "suspended", p_reason: "phase-2 test",
});
check("owner suspends target", !susp.error, susp.error?.message);

const tAd2 = await t.from("listings").insert({
  user_id: tId, title: "TEST ONLY - uadm ad two",
  description: "should be blocked", category: "Electronics",
  price: 200, location: "Abuja", status: "active",
});
check("suspended user cannot post ads", !!tAd2.error, "(expected error)");

const tEdit = await t.from("listings")
  .update({ title: "TEST ONLY - edited while suspended" })
  .eq("id", ad1.id);
check("suspended user cannot edit ads", !!tEdit.error, "(expected error)");

const tReport = await t.from("reports").insert({
  reporter_id: tId, listing_id: ad1.id, reason: "should be blocked",
});
check("suspended user cannot file reports", !!tReport.error, "(expected error)");

// --- 7. Restore lifts the lockout ------------------------------------------
const rest = await a.rpc("admin_set_user_status", {
  p_user_id: tId, p_status: "active", p_reason: null,
});
check("owner restores target", !rest.error, rest.error?.message);
const { data: ad2, error: ad2Err } = await t
  .from("listings")
  .insert({
    user_id: tId, title: "TEST ONLY - uadm ad two",
    description: "temporary phase-2 test ad", category: "Electronics",
    price: 200, location: "Abuja", status: "active",
  })
  .select("id, status")
  .single();
check("restored user can post again", !ad2Err && ad2?.status === "pending",
  ad2Err?.message ?? `status=${ad2?.status}`);
if (ad2) listingIds.push(ad2.id);

// --- 8. Nobody can grant themselves the verified badge ----------------------
const selfVerify = await n
  .from("profiles")
  .update({ verified: true })
  .eq("id", nId);
check("user cannot verify themselves", !!selfVerify.error, "(expected error)");

const doVerify = await a.rpc("admin_verify_user", {
  p_user_id: tId, p_verified: true,
});
check("owner can verify someone else", !doVerify.error, doVerify.error?.message);
const { data: tProfile } = await anon
  .from("profiles")
  .select("verified")
  .eq("id", tId)
  .maybeSingle();
check("target's verified badge is now public", tProfile?.verified === true,
  JSON.stringify(tProfile));

// --- 8b. Blue mark (RUN-27) — skips until the SQL has been run ------------
const blueProbe = await anon.rpc("admin_set_blue_verified", {
  p_user_id: tId, p_blue: true,
});
if (
  blueProbe.error &&
  /does not exist|could not find the function/i.test(blueProbe.error.message)
) {
  console.log("  SKIP  blue mark: run RUN-THIS-IN-SUPABASE-27.sql first");
} else {
  const nBlue = await n.rpc("admin_set_blue_verified", {
    p_user_id: tId, p_blue: true,
  });
  check("stranger cannot grant the blue mark (denied)", !!nBlue.error,
    "(expected error)");

  const selfBlue = await n
    .from("profiles")
    .update({ blue_verified: true })
    .eq("id", nId);
  check("user cannot grant themselves the blue mark", !!selfBlue.error,
    "(expected error)");

  const doBlue = await a.rpc("admin_set_blue_verified", {
    p_user_id: tId, p_blue: true,
  });
  check("owner can grant the blue mark", !doBlue.error, doBlue.error?.message);

  const { data: tBlue } = await anon
    .from("profiles")
    .select("blue_verified")
    .eq("id", tId)
    .maybeSingle();
  check("target's blue mark is now public", tBlue?.blue_verified === true,
    JSON.stringify(tBlue));

  const listed = (await a.rpc("admin_list_users", {
    p_search: tAuth.session.user.email, p_limit: 10,
  })).data;
  check("admin list returns the blue flag",
    Array.isArray(listed) && listed.length === 1 &&
      listed[0].blue_verified === true,
    JSON.stringify(listed));

  const blueAudit = (await a.rpc("admin_audit_log", { p_limit: 200 })).data;
  check("audit log holds user.blue_verify for the target",
    Array.isArray(blueAudit) &&
      blueAudit.some((r) => r.action === "user.blue_verify" && r.target_id === tId),
    JSON.stringify((blueAudit ?? []).slice(0, 5)));

  const unBlue = await a.rpc("admin_set_blue_verified", {
    p_user_id: tId, p_blue: false,
  });
  check("owner can revoke the blue mark", !unBlue.error, unBlue.error?.message);
  const { data: tBlue2 } = await anon
    .from("profiles")
    .select("blue_verified")
    .eq("id", tId)
    .maybeSingle();
  check("revoked blue mark is gone", tBlue2?.blue_verified === false,
    JSON.stringify(tBlue2));
}

// --- 9. Granular ad permissions: moderator vs finance ----------------------
await a.rpc("admin_add_staff", { p_email: mAuth.session.user.email, p_role: "moderator" });
await a.rpc("admin_add_staff", { p_email: fAuth.session.user.email, p_role: "finance" });

const mAds = await m.rpc("admin_ads");
check("moderator can view all ads (ads.view)",
  !mAds.error && Array.isArray(mAds.data) && mAds.data.length > 0,
  mAds.error?.message ?? JSON.stringify(mAds.data)?.slice(0, 80));

const mDelete = await m.from("listings").delete().eq("id", ad2.id);
check("moderator CANNOT delete ads (no ads.delete)", !!mDelete.error,
  "(expected error)");

const mApprove = await m.from("listings")
  .update({ status: "active" })
  .eq("id", ad1.id);
check("moderator CAN approve ads (ads.approve)", !mApprove.error,
  mApprove.error?.message);

const mSuspend = await m.rpc("admin_set_user_status", {
  p_user_id: nId, p_status: "suspended", p_reason: null,
});
check("moderator cannot suspend users (no users.suspend)", !!mSuspend.error,
  "(expected error)");

const fAds = await f.rpc("admin_ads");
check("finance sees NO ads (no ads.view)",
  !fAds.error && Array.isArray(fAds.data) && fAds.data.length === 0,
  JSON.stringify(fAds.data ?? fAds.error?.message));
const fList = await f.rpc("admin_list_users");
check("finance sees NO users (no users.view)",
  !fList.error && Array.isArray(fList.data) && fList.data.length === 0,
  JSON.stringify(fList.data ?? fList.error?.message));

// --- 10. Owner protection --------------------------------------------------
const selfSet = await a.rpc("admin_set_user_status", {
  p_user_id: aId, p_status: "suspended", p_reason: null,
});
check("owner cannot suspend their own account", !!selfSet.error, "(expected error)");

// T needs a staff row before it can be promoted to owner
await a.rpc("admin_add_staff", { p_email: tAuth.session.user.email, p_role: "moderator" });
await a.rpc("admin_set_staff", { p_user_id: tId, p_role: "owner", p_status: "active" });
const suspendOwner = await a.rpc("admin_set_user_status", {
  p_user_id: tId, p_status: "suspended", p_reason: null,
});
check("the owner account cannot be suspended", !!suspendOwner.error,
  suspendOwner.error?.message ?? "(expected error)");
await a.rpc("admin_set_staff", { p_user_id: tId, p_role: "moderator", p_status: "active" });

// --- 11. Reports about a user surface in their detail ----------------------
await n.from("reports").insert({
  reporter_id: nId, listing_id: ad1.id, reason: "TEST ONLY - phase 2 report",
});
const tReports = (await a.rpc("admin_user_reports", { p_user_id: tId })).data;
check("owner sees reports involving the target's ads",
  Array.isArray(tReports) && tReports.some((r) => r.listing_id === ad1.id),
  JSON.stringify(tReports));

// --- 12. Audit log recorded the account actions ----------------------------
// 0011 builds this as 'user.' || p_status, so a suspend is recorded as
// "user.suspended" (and a restore as "user.restore").
const audit = (await a.rpc("admin_audit_log", { p_limit: 200 })).data;
check(
  "audit log holds user.suspended + user.verify for the target",
  Array.isArray(audit) &&
    audit.some((r) => r.action === "user.suspended" && r.target_id === tId) &&
    audit.some((r) => r.action === "user.verify" && r.target_id === tId),
  JSON.stringify(audit?.slice(0, 10).map((r) => r.action)),
);

// --- 12b. Account deletion (RUN-28) — skips until the SQL has been run ----
const delProbe = await anon.rpc("admin_delete_user", { p_user_id: nId });
if (
  delProbe.error &&
  /does not exist|could not find the function/i.test(delProbe.error.message)
) {
  console.log("  SKIP  account deletion: run RUN-THIS-IN-SUPABASE-28.sql first");
} else {
  // A fresh scammer with one ad — deleting them must take the ad too.
  const vAuth = await signUp("victim");
  check("victim signs up", !vAuth.error && !!vAuth.session,
    vAuth.error?.message);
  const vId = vAuth.session.user.id;
  throwaway.push(vId);
  const v = withToken(vAuth.session);
  const { data: vAd, error: vAdErr } = await v
    .from("listings")
    .insert({
      user_id: vId, title: "TEST ONLY - scam ad",
      description: "should vanish with its owner", category: "Electronics",
      price: 100, location: "Lagos", status: "active",
    })
    .select("id")
    .single();
  check("victim creates an ad", !vAdErr && !!vAd, vAdErr?.message);

  const nDel = await n.rpc("admin_delete_user", { p_user_id: vId });
  check("stranger cannot delete accounts (denied)", !!nDel.error,
    "(expected error)");

  const selfDel = await a.rpc("admin_delete_user", { p_user_id: aId });
  check("owner cannot delete their own account", !!selfDel.error,
    "(expected error)");

  const doDel = await a.rpc("admin_delete_user", { p_user_id: vId });
  check("owner can delete a scammer account", !doDel.error,
    doDel.error?.message);

  const gone = await svc.auth.admin.getUserById(vId);
  check("the account is really gone", !!gone.error, JSON.stringify(gone.error));

  if (vAd) {
    const { data: adGone } = await svc
      .from("listings")
      .select("id")
      .eq("id", vAd.id)
      .maybeSingle();
    check("their ad cascaded away with them", adGone == null,
      JSON.stringify(adGone));
  } else {
    console.log("  SKIP  cascade check (no victim ad to check)");
  }

  const delAudit = (await a.rpc("admin_audit_log", { p_limit: 200 })).data;
  check("audit log holds user.delete for the scammer",
    Array.isArray(delAudit) &&
      delAudit.some((r) => r.action === "user.delete" && r.target_id === vId),
    JSON.stringify((delAudit ?? []).slice(0, 5)));
}

// --- 13. Cleanup -----------------------------------------------------------
await a.rpc("admin_remove_staff", { p_user_id: mId });
await a.rpc("admin_remove_staff", { p_user_id: fId });
await a.rpc("admin_remove_staff", { p_user_id: tId });

await svc.from("admin_audit_logs").delete().in("actor_id", throwaway);
await svc.from("reports").delete().in("reporter_id", throwaway);
await svc.from("listings").delete().in("user_id", throwaway);
await svc.from("user_moderation").delete().in("user_id", throwaway);
for (const c of [a, t, m, n, f]) await c.auth.signOut();
for (const uid of throwaway) {
  await svc.auth.admin.deleteUser(uid).catch(() => {});
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
