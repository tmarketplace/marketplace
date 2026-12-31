// Moderation test: new ads wait for approval, stay hidden from the public,
// owners can't self-approve, relists/edits/resubmits go back to review, and
// chat participants keep seeing the ad they're discussing.
//
// Requires supabase/migrations/0007_moderation.sql to be run first.
import { readFileSync } from "node:fs";

// Load .env.local (node doesn't read it automatically)
const env = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
for (const line of env.split(/\r?\n/)) {
  const m = line.match(/^([^#=]+)=(.*)$/);
  if (m) process.env[m[1].trim()] = m[2].trim();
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

// --- 1. An owner + a stranger sign up ------------------------------------
const { data: ownerAuth, error: e1 } = await createClient(url, key).auth.signUp({
  email: `mod-owner-${stamp}@mailinator.com`,
  password: "TestPass123!",
});
const { data: strangerAuth, error: e2 } = await createClient(url, key).auth.signUp({
  email: `mod-stranger-${stamp}@mailinator.com`,
  password: "TestPass123!",
});
check(
  "2 users signed up",
  !e1 && !e2 && ownerAuth?.user && strangerAuth?.user,
  (e1 || e2)?.message,
);

const owner = createClient(url, key, {
  global: { headers: { Authorization: `Bearer ${ownerAuth.session.access_token}` } },
});
const stranger = createClient(url, key, {
  global: { headers: { Authorization: `Bearer ${strangerAuth.session.access_token}` } },
});
const anon = createClient(url, key);

// --- 2. Moderation must be set up ----------------------------------------
const { data: isAdmin, error: adminErr } = await owner.rpc("is_admin");
if (adminErr) {
  console.error(`\nmoderation is not set up: ${adminErr.message}`);
  console.error("Run supabase/migrations/0007_moderation.sql in Supabase first.");
  process.exit(1);
}
check("regular users are not admins", isAdmin === false, `got ${isAdmin}`);

// --- 3. New ad (even claiming status 'active') waits for review ----------
const { data: ad, error: e3 } = await owner
  .from("listings")
  .insert({
    user_id: ownerAuth.user.id,
    title: "TEST ONLY - moderation ad",
    description: "temporary",
    category: "Electronics",
    price: 1000,
    location: "Lagos, Lagos",
    status: "active", // trying to sneak it straight to live
  })
  .select("id, status")
  .single();
check("owner created ad", !e3 && !!ad, e3?.message);
check(
  "new ad waits for review (status = pending)",
  ad?.status === "pending",
  `got ${ad?.status}`,
);

// --- 4. Hidden from the public, visible to the owner ---------------------
const { data: ownerView } = await owner.from("listings").select("id").eq("id", ad.id);
check("owner can see own pending ad", (ownerView?.length ?? 0) === 1);
const { data: strangerView } = await stranger.from("listings").select("id").eq("id", ad.id);
check("stranger cannot see pending ad", (strangerView?.length ?? 0) === 0,
  `got ${strangerView?.length}`);
const { data: anonView } = await anon.from("listings").select("id").eq("id", ad.id);
check("anonymous visitors cannot see pending ad", (anonView?.length ?? 0) === 0,
  `got ${anonView?.length}`);

// --- 5. Owner cannot approve their own ad --------------------------------
await owner.from("listings").update({ status: "active" }).eq("id", ad.id);
const { data: afterApprove } = await owner
  .from("listings").select("status").eq("id", ad.id).single();
check("owner cannot self-approve", afterApprove?.status === "pending",
  `got ${afterApprove?.status}`);

// --- 6. Editing keeps it in the queue ------------------------------------
await owner.from("listings").update({ title: "TEST ONLY - edited" }).eq("id", ad.id);
const { data: afterEdit } = await owner
  .from("listings").select("status").eq("id", ad.id).single();
check("edit keeps ad in review", afterEdit?.status === "pending",
  `got ${afterEdit?.status}`);

// --- 7. Mark sold works without review; relist returns to review ----------
await owner.from("listings").update({ status: "sold" }).eq("id", ad.id);
const { data: afterSold } = await owner
  .from("listings").select("status").eq("id", ad.id).single();
check("owner can mark sold", afterSold?.status === "sold", `got ${afterSold?.status}`);

await owner.from("listings").update({ status: "active" }).eq("id", ad.id);
const { data: afterRelist } = await owner
  .from("listings").select("status").eq("id", ad.id).single();
check("relist returns to review", afterRelist?.status === "pending",
  `got ${afterRelist?.status}`);

// --- 8. A rejected ad is resubmitted by editing it -----------------------
await owner.from("listings").update({ status: "removed" }).eq("id", ad.id); // simulate a rejection
await owner.from("listings").update({ title: "TEST ONLY - fixed" }).eq("id", ad.id);
const { data: afterFix } = await owner
  .from("listings").select("status").eq("id", ad.id).single();
check("editing a rejected ad resubmits it", afterFix?.status === "pending",
  `got ${afterFix?.status}`);

// --- 9. Strangers can't touch it -----------------------------------------
const { data: strangerWrite } = await stranger
  .from("listings")
  .update({ status: "active" })
  .eq("id", ad.id)
  .select("id");
check("stranger cannot update the ad", (strangerWrite?.length ?? 0) === 0,
  `got ${strangerWrite?.length}`);
const { data: strangerDelete } = await stranger
  .from("listings").delete().eq("id", ad.id).select("id");
check("stranger cannot delete the ad", (strangerDelete?.length ?? 0) === 0,
  `got ${strangerDelete?.length}`);
const { data: stillThere } = await owner
  .from("listings").select("status").eq("id", ad.id).single();
check("ad is untouched by stranger", stillThere?.status === "pending",
  `got ${stillThere?.status}`);

// --- 10. Chat participants keep seeing the ad ----------------------------
const { error: eConv } = await stranger.from("conversations").insert({
  listing_id: ad.id,
  buyer_id: strangerAuth.user.id,
  seller_id: ownerAuth.user.id,
});
check("stranger can start a chat on the ad", !eConv, eConv?.message);
const { data: participantView } = await stranger
  .from("listings").select("id").eq("id", ad.id);
check("chat participant can still see the ad", (participantView?.length ?? 0) === 1,
  `got ${participantView?.length}`);

// --- 11. Regular users can't read the reports queue ----------------------
const { data: myReports } = await owner.from("reports").select("id");
check("regular users only see their own reports", (myReports?.length ?? 0) === 0,
  `got ${myReports?.length}`);

// --- Cleanup: remove the test ad (chat cascades with it) -----------------
const { error: delErr } = await owner.from("listings").delete().eq("id", ad.id);
check("owner can delete own ad", !delErr, delErr?.message);
const { data: gone } = await owner.from("listings").select("id").eq("id", ad.id);
check("ad is gone after delete", (gone?.length ?? 0) === 0);

await owner.auth.signOut();
await stranger.auth.signOut();

// The accounts too — otherwise they pile up on Admin > Users
const svc = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
await svc.from("admin_audit_logs").delete().in("actor_id", [
  ownerAuth.user.id,
  strangerAuth.user.id,
]);
for (const uid of [ownerAuth.user.id, strangerAuth.user.id])
  await svc.auth.admin.deleteUser(uid).catch(() => {});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
