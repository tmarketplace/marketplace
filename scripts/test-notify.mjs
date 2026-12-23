// Email notification test for POST /api/notify:
//   auth → message email → duplicate/burst guards → admin-only listing emails.
//
// Requires TWO things before it can run (it SKIPs otherwise):
//   1. .env.local filled in: SUPABASE_SERVICE_ROLE_KEY, BREVO_API_KEY,
//      BREVO_FROM_EMAIL (and the Brevo sender address verified)
//   2. a local server:  npm run dev   (or NOTIFY_URL=https://tonlists.netlify.app)
//
// Every email goes to a throwaway mailinator.com inbox.
import { readFileSync } from "node:fs";

// Load .env.local (node doesn't read it automatically)
const env = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
for (const line of env.split(/\r?\n/)) {
  const m = line.match(/^([^#=]+)=(.*)$/);
  if (m) process.env[m[1].trim()] = m[2].trim();
}

const BASE = (process.env.NOTIFY_URL || "http://localhost:3000").replace(
  /\/+$/,
  "",
);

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

// --- 0. Preconditions -----------------------------------------------------
const required = ["SUPABASE_SERVICE_ROLE_KEY", "BREVO_API_KEY", "BREVO_FROM_EMAIL"];
const missing = required.filter((k) => !process.env[k]);
if (missing.length) {
  console.log(
    `  SKIP  fill these in .env.local first: ${missing.join(", ")} (see LAUNCH.md — email setup)`,
  );
  process.exit(0);
}

let up = true;
try {
  const probe = await fetch(`${BASE}/api/notify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  await probe.json().catch(() => {});
} catch {
  up = false;
}
if (!up) {
  console.log(`  SKIP  no server at ${BASE} — run "npm run dev" first`);
  process.exit(0);
}

const { createClient } = await import("@supabase/supabase-js");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const anon = createClient(url, key);
const svc = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function notify(token, body) {
  const res = await fetch(`${BASE}/api/notify`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

const stamp = Date.now();

// --- 1. Two users sign up ------------------------------------------------
const { data: sellerAuth, error: e1 } = await anon.auth.signUp({
  email: `notify-seller-${stamp}@mailinator.com`,
  password: "TestPass123!",
});
const { data: buyerAuth, error: e2 } = await anon.auth.signUp({
  email: `notify-buyer-${stamp}@mailinator.com`,
  password: "TestPass123!",
});
check(
  "2 users signed up",
  !e1 && !e2 && sellerAuth?.user && buyerAuth?.user,
  (e1 || e2)?.message,
);

const seller = sellerAuth.session;
const buyer = buyerAuth.session;
const sellerClient = createClient(url, key, {
  global: { headers: { Authorization: `Bearer ${seller.access_token}` } },
});
const buyerClient = createClient(url, key, {
  global: { headers: { Authorization: `Bearer ${buyer.access_token}` } },
});

// --- 2. Listing + conversation + message ---------------------------------
const { data: listing, error: e3 } = await sellerClient
  .from("listings")
  .insert({
    user_id: seller.user.id,
    title: "TEST ONLY - Notify test item",
    description: "temporary",
    category: "Electronics",
    price: 50000,
    location: "Lagos",
    status: "active",
  })
  .select("id, status")
  .single();
check("seller created listing", !e3 && !!listing, e3?.message);

const { data: conv, error: e4 } = await buyerClient
  .from("conversations")
  .insert({
    listing_id: listing.id,
    buyer_id: buyer.user.id,
    seller_id: seller.user.id,
  })
  .select("id")
  .single();
check("buyer created conversation", !e4 && !!conv, e4?.message);

const { data: msg, error: e5 } = await buyerClient
  .from("messages")
  .insert({
    conversation_id: conv.id,
    sender_id: buyer.user.id,
    body: "Hello! Is this still available?",
  })
  .select("id")
  .single();
check("buyer sent message", !e5 && !!msg, e5?.message);

// --- 3. Auth checks -------------------------------------------------------
const noToken = await notify(null, {
  event: "message",
  message_id: msg.id,
});
check("missing token rejected (401)", noToken.status === 401, `got ${noToken.status}`);

const badEvent = await notify(buyer.access_token, { event: "drop-table" });
check("unknown event rejected (400)", badEvent.status === 400, `got ${badEvent.status}`);

// --- 4. The real message email -------------------------------------------
const first = await notify(buyer.access_token, {
  event: "message",
  message_id: msg.id,
});
check(
  "message email sent",
  first.status === 200 && first.data.sent === true && !!first.data.brevoId,
  JSON.stringify(first.data),
);

// --- 5. Guards ------------------------------------------------------------
const replay = await notify(buyer.access_token, {
  event: "message",
  message_id: msg.id,
});
check(
  "replayed message not re-mailed",
  replay.status === 200 && replay.data.sent === false,
  JSON.stringify(replay.data),
);

const { data: msg2 } = await buyerClient
  .from("messages")
  .insert({
    conversation_id: conv.id,
    sender_id: buyer.user.id,
    body: "Second message right after the first.",
  })
  .select("id")
  .single();
const burst = await notify(buyer.access_token, {
  event: "message",
  message_id: msg2.id,
});
check(
  "burst message not re-mailed",
  burst.status === 200 && burst.data.sent === false,
  JSON.stringify(burst.data),
);

// --- 6. Listing emails are admin-only ------------------------------------
const notAdmin = await notify(buyer.access_token, {
  event: "listing_approved",
  listing_id: listing.id,
});
check("non-admin blocked from listing emails (403)", notAdmin.status === 403, `got ${notAdmin.status}`);

// --- 7. Positive listing paths (grant the test seller admin, then revoke) -
await svc.from("admin_users").insert({ user_id: seller.user.id });

// Make the ad live as an admin (the moderation trigger lets admins through).
await sellerClient.from("listings").update({ status: "active" }).eq("id", listing.id);

const approved = await notify(seller.access_token, {
  event: "listing_approved",
  listing_id: listing.id,
});
check(
  "approval email sent to owner",
  approved.status === 200 && approved.data.sent === true && !!approved.data.brevoId,
  JSON.stringify(approved.data),
);

const mismatch = await notify(seller.access_token, {
  event: "listing_rejected",
  listing_id: listing.id,
});
check(
  "reject email skipped while ad is live",
  mismatch.status === 200 && mismatch.data.sent === false,
  JSON.stringify(mismatch.data),
);

await sellerClient.from("listings").update({ status: "removed" }).eq("id", listing.id);
const rejected = await notify(seller.access_token, {
  event: "listing_rejected",
  listing_id: listing.id,
});
check(
  "rejection email sent to owner",
  rejected.status === 200 && rejected.data.sent === true && !!rejected.data.brevoId,
  JSON.stringify(rejected.data),
);

// --- 8. Revoke admin + cleanup -------------------------------------------
await svc.from("admin_users").delete().eq("user_id", seller.user.id);

const revoked = await notify(seller.access_token, {
  event: "listing_approved",
  listing_id: listing.id,
});
check("revoked admin blocked again (403)", revoked.status === 403, `got ${revoked.status}`);

await svc.from("listings").delete().eq("id", listing.id);
await svc.from("messages").delete().eq("conversation_id", conv.id);
await svc.from("conversations").delete().eq("id", conv.id);
await sellerClient.auth.signOut();
await buyerClient.auth.signOut();

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
