// Phase 4 test for the 0013_trust_moderation.sql powers:
//   settings kill switch → risk flags → trusted sellers auto-publish →
//   rejected ads always re-queue → queue reasons.
//
// Requires SUPABASE_SERVICE_ROLE_KEY in .env.local (it bootstraps a
// throwaway owner, then cleans up) — SKIPs otherwise. Also SKIPs until
// RUN-THIS-IN-SUPABASE-6.sql has been run in the Supabase SQL Editor.
//
// NOTE: this test briefly relaxes the global thresholds (min_account_days 7 → 0)
// and flips the kill switch, then restores the exact production defaults
// (auto_publish=true, min_account_days=7, min_approved_ads=1) in a finally
// block — so a failure mid-run can never leave smart moderation changed.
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
const probe = await anon.rpc("trust_profile", { p_user_id: "00000000-0000-0000-0000-000000000000" });
if (probe.error && /does not exist|could not find the function/i.test(probe.error.message)) {
  console.log(
    "  SKIP  run RUN-THIS-IN-SUPABASE-6.sql in the Supabase SQL Editor first",
  );
  process.exit(0);
}
check("trust_profile() exists", !probe.error, probe.error?.message);

// --- 1. moderation_settings is hidden from the API -------------------------
const hidden = await anon.from("moderation_settings").select("*");
check(
  "moderation_settings invisible to PostgREST (RLS, no policies)",
  !hidden.error && Array.isArray(hidden.data) && hidden.data.length === 0,
  hidden.error?.message ?? JSON.stringify(hidden.data),
);

// --- 2. Two users sign up --------------------------------------------------
const signUp = async (label) => {
  const { data, error } = await anon.auth.signUp({
    email: `trust-${label}-${stamp}@mailinator.com`,
    password: "TestPass123!",
  });
  return { session: data?.session, error };
};
const sAuth = await signUp("seller");
const oAuth = await signUp("owner");
check(
  "2 users signed up",
  !sAuth.error && !oAuth.error && sAuth.session && oAuth.session,
  (sAuth.error || oAuth.error)?.message,
);

const withToken = (s) =>
  createClient(url, key, {
    global: { headers: { Authorization: `Bearer ${s.access_token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
const s = withToken(sAuth.session);
const o = withToken(oAuth.session);
const svc = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const sId = sAuth.session.user.id;
const oId = oAuth.session.user.id;
const listingIds = [];

// --- 3. Bootstrap O as owner (trusted service-role path) -------------------
const { error: bootErr } = await svc
  .from("admin_staff")
  .insert({ user_id: oId, role: "owner", status: "active" });
check("O bootstrapped as owner", !bootErr, bootErr?.message);

// Fresh ads for the seller, inserted with no status so the column default
// ('active') reaches moderate_listing() and the trigger decides.
const sell = async (title) => {
  const { data, error } = await s
    .from("listings")
    .insert({
      user_id: sId,
      title,
      description: "temporary trust test ad",
      category: "Electronics",
      price: 500,
      location: "Lagos",
    })
    .select("id, status")
    .single();
  if (data) listingIds.push(data.id);
  return { data, error };
};

try {
  // --- 4. A brand-new seller always queues --------------------------------
  const ad1 = await sell("TEST ONLY - trust ad one");
  check(
    "new seller's ad is forced into review (pending)",
    !ad1.error && ad1.data?.status === "pending",
    ad1.error?.message ?? `status=${ad1.data?.status}`,
  );

  // --- 5. trust_profile explains why --------------------------------------
  const prof1 = (await s.rpc("trust_profile", { p_user_id: sId })).data;
  check(
    "trust_profile: not eligible, flagged new_account, smart moderation on",
    prof1?.eligible === false &&
      Array.isArray(prof1?.risk_flags) &&
      prof1.risk_flags.includes("new_account") &&
      prof1.auto_publish_on === true &&
      prof1.min_account_days === 7,
    JSON.stringify(prof1),
  );

  // --- 6. Settings RPCs are permission-gated -------------------------------
  const ownerSettings = (await o.rpc("admin_get_moderation_settings")).data;
  check(
    "owner reads settings (auto_publish=true, min_account_days=7)",
    ownerSettings?.auto_publish === true && ownerSettings?.min_account_days === 7,
    JSON.stringify(ownerSettings),
  );

  const strangerSettings = await s.rpc("admin_get_moderation_settings");
  check(
    "seller without settings.manage gets null",
    !strangerSettings.error && strangerSettings.data === null,
    JSON.stringify(strangerSettings.data ?? strangerSettings.error?.message),
  );

  const denied = await s.rpc("admin_set_moderation_settings", {
    p_auto_publish: false,
  });
  check(
    "seller cannot change settings (denied)",
    !!denied.error,
    "(expected error)",
  );

  // --- 7. Relax the age gate so this fresh account can qualify -------------
  // (We cannot backdate auth.users from the API; the thresholds are the
  //  supported way to test eligibility. Defaults are restored below.)
  const relaxed = await o.rpc("admin_set_moderation_settings", {
    p_auto_publish: true,
    p_min_account_days: 0,
    p_min_approved_ads: 1,
  });
  check(
    "owner relaxes min_account_days to 0",
    !relaxed.error && relaxed.data?.min_account_days === 0,
    relaxed.error?.message ?? JSON.stringify(relaxed.data),
  );

  // --- 8. One approved ad later the seller is trusted ----------------------
  const approve1 = await o
    .from("listings")
    .update({ status: "active" })
    .eq("id", ad1.data.id)
    .select("status")
    .single();
  check(
    "owner approves the first ad",
    !approve1.error && approve1.data?.status === "active",
    approve1.error?.message ?? `status=${approve1.data?.status}`,
  );

  const ad2 = await sell("TEST ONLY - trust ad two (auto-publish)");
  check(
    "trusted seller's next ad publishes INSTANTLY (active)",
    !ad2.error && ad2.data?.status === "active",
    ad2.error?.message ?? `status=${ad2.data?.status}`,
  );

  const prof2 = (await s.rpc("trust_profile", { p_user_id: sId })).data;
  check(
    "trust_profile now eligible with zero risk flags",
    prof2?.eligible === true &&
      Array.isArray(prof2?.risk_flags) &&
      prof2.risk_flags.length === 0 &&
      prof2.approved_ads >= 1,
    JSON.stringify(prof2),
  );

  // --- 9. The kill switch turns auto-publish off ---------------------------
  const off = await o.rpc("admin_set_moderation_settings", {
    p_auto_publish: false,
    p_min_account_days: 0,
    p_min_approved_ads: 1,
  });
  check("owner flips kill switch (auto_publish=false)", !off.error && off.data?.auto_publish === false,
    off.error?.message ?? JSON.stringify(off.data));

  const ad3 = await sell("TEST ONLY - trust ad three (kill switch)");
  check(
    "kill switch: trusted seller queues again (pending)",
    !ad3.error && ad3.data?.status === "pending",
    ad3.error?.message ?? `status=${ad3.data?.status}`,
  );

  // --- 10. A rejected ad can never be self-reversed ------------------------
  const hide2 = await o
    .from("listings")
    .update({ status: "removed" })
    .eq("id", ad2.data.id)
    .select("status")
    .single();
  check(
    "owner hides a previously-live ad",
    !hide2.error && hide2.data?.status === "removed",
    hide2.error?.message ?? `status=${hide2.data?.status}`,
  );

  // While the reject still stands, the seller carries the flag — and the
  // queue can say so for ad3, which is still waiting for review.
  const profRej = (await s.rpc("trust_profile", { p_user_id: sId })).data;
  check(
    "rejected ad raises the rejected_ad risk flag",
    Array.isArray(profRej?.risk_flags) && profRej.risk_flags.includes("rejected_ad"),
    JSON.stringify(profRej?.risk_flags),
  );

  const reasonsOwner = await o.rpc("admin_queue_reasons");
  const ownerReasons = reasonsOwner.data;
  const row3 =
    ownerReasons && typeof ownerReasons === "object"
      ? ownerReasons[ad3.data.id]
      : undefined;
  check(
    "owner sees queue reasons for pending ads",
    !reasonsOwner.error && !!row3,
    reasonsOwner.error?.message ?? JSON.stringify(Object.keys(ownerReasons ?? {})),
  );
  check(
    "queue reason names the rejected_ad flag",
    Array.isArray(row3?.flags) && row3.flags.includes("rejected_ad"),
    JSON.stringify(row3),
  );

  // ...now the seller edits the rejected ad: forced back through the queue.
  const resubmit = await s
    .from("listings")
    .update({ title: "TEST ONLY - trust ad two (edited after reject)" })
    .eq("id", ad2.data.id)
    .select("status")
    .single();
  check(
    "editing a rejected ad re-queues it (never self-reverses to active)",
    !resubmit.error && resubmit.data?.status === "pending",
    resubmit.error?.message ?? `status=${resubmit.data?.status}`,
  );

  const reasonsStranger = await s.rpc("admin_queue_reasons");
  check(
    "seller without ads.view gets {} from admin_queue_reasons",
    !reasonsStranger.error &&
      reasonsStranger.data &&
      Object.keys(reasonsStranger.data).length === 0,
    JSON.stringify(reasonsStranger.data ?? reasonsStranger.error?.message),
  );
} finally {
  // --- Restore the exact production defaults, whatever happened above ------
  const restore = await o.rpc("admin_set_moderation_settings", {
    p_auto_publish: true,
    p_min_account_days: 7,
    p_min_approved_ads: 1,
  });
  const after = (await o.rpc("admin_get_moderation_settings")).data;
  check(
    "settings restored to production defaults (true / 7 / 1)",
    !restore.error &&
      after?.auto_publish === true &&
      after?.min_account_days === 7 &&
      after?.min_approved_ads === 1,
    restore.error?.message ?? JSON.stringify(after),
  );
}

// Cleanup: audit rows written by these throwaway users, their ads, their
// staff row and finally the throwaway accounts themselves.
const throwaway = [oId, sId];
await svc.from("admin_audit_logs").delete().in("actor_id", throwaway);
await svc.from("listings").delete().in("id", listingIds);
await svc.from("admin_staff").delete().in("user_id", throwaway);
await o.auth.signOut();
await s.auth.signOut();
for (const uid of throwaway) {
  await svc.auth.admin.deleteUser(uid).catch(() => {});
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
