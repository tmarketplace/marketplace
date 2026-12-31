// End-to-end chat test: signup → listing → conversation → message →
// unread count → read receipts → privacy (stranger can't see the thread).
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

// --- 1. Two buyers + one stranger sign up -------------------------------
const { data: buyerAuth, error: e1 } = await createClient(url, key).auth.signUp({
  email: `chat-buyer-${stamp}@mailinator.com`,
  password: "TestPass123!",
});
const { data: sellerAuth, error: e2 } = await createClient(url, key).auth.signUp({
  email: `chat-seller-${stamp}@mailinator.com`,
  password: "TestPass123!",
});
const { data: strangerAuth } = await createClient(url, key).auth.signUp({
  email: `chat-stranger-${stamp}@mailinator.com`,
  password: "TestPass123!",
});
check("3 users signed up", !e1 && !e2 && buyerAuth?.user && sellerAuth?.user && strangerAuth?.user,
  (e1 || e2)?.message);

const buyer = buyerAuth.session;
const seller = sellerAuth.session;
const stranger = strangerAuth.session;

// Service role for fixture surgery — the moderation trigger re-queues
// non-admin writes, so §13 grants the seller momentary admin rights
// (the same trick as test-stats / test-notify).
const svc = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const buyerClient = createClient(url, key, {
  global: { headers: { Authorization: `Bearer ${buyer.access_token}` } },
});
const sellerClient = createClient(url, key, {
  global: { headers: { Authorization: `Bearer ${seller.access_token}` } },
});
const strangerClient = createClient(url, key, {
  global: { headers: { Authorization: `Bearer ${stranger.access_token}` } },
});

// --- 2. Seller posts a listing ------------------------------------------
const { data: listing, error: e3 } = await sellerClient
  .from("listings")
  .insert({
    user_id: seller.user.id,
    title: "TEST ONLY - Chat test item",
    description: "temporary",
    category: "Electronics",
    price: 50000,
    location: "Lagos",
    status: "active",
  })
  .select("id")
  .single();
check("seller created listing", !e3 && !!listing, e3?.message);

// --- 3. Buyer starts a conversation on it -------------------------------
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

// --- 4. Duplicate thread is blocked (unique index) ----------------------
const { error: e5 } = await buyerClient
  .from("conversations")
  .insert({
    listing_id: listing.id,
    buyer_id: buyer.user.id,
    seller_id: seller.user.id,
  });
check("duplicate conversation blocked", !!e5, "(expected unique violation)");

// --- 5. Buyer sends a message -------------------------------------------
const { data: msg, error: e6 } = await buyerClient
  .from("messages")
  .insert({
    conversation_id: conv.id,
    sender_id: buyer.user.id,
    body: "Hello! Is this still available?",
  })
  .select("id")
  .single();
check("buyer sent message", !e6 && !!msg, e6?.message);

// --- 6. Seller sees the message (RLS read works) ------------------------
const { data: sellerMsgs, error: e7 } = await sellerClient
  .from("messages")
  .select("*")
  .eq("conversation_id", conv.id);
check("seller can read messages", !e7 && sellerMsgs?.length === 1,
  `got ${sellerMsgs?.length ?? "error"}: ${e7?.message}`);

// --- 7. Stranger sees NOTHING (privacy) ---------------------------------
const { data: strangerConvs } = await strangerClient
  .from("conversations")
  .select("id")
  .eq("id", conv.id);
const { data: strangerMsgs } = await strangerClient
  .from("messages")
  .select("*")
  .eq("conversation_id", conv.id);
check("stranger cannot see conversation", (strangerConvs?.length ?? 0) === 0);
check("stranger cannot see messages", (strangerMsgs?.length ?? 0) === 0);

// --- 8. Stranger cannot post into the thread ----------------------------
const { error: e9 } = await strangerClient.from("messages").insert({
  conversation_id: conv.id,
  sender_id: stranger.user.id,
  body: "intruder!",
});
check("stranger cannot send into thread", !!e9, "(expected RLS violation)");

// --- 9. Unread badge count ----------------------------------------------
const { data: unreadBefore } = await sellerClient.rpc("my_unread_count");
check("seller unread count = 1", unreadBefore === 1, `got ${unreadBefore}`);

// --- 10. Seller opens thread → count resets -----------------------------
// mark_conversation_read (0008_chat_read_clock.sql) stamps the SERVER clock
// so a lagging device clock can't leave the badge stuck.
const { error: readErr } = await sellerClient.rpc("mark_conversation_read", {
  p_conversation_id: conv.id,
});
if (readErr && /does not exist|could not find the function/i.test(readErr.message)) {
  console.log("  SKIP  unread resets to 0 after read (run 0008_chat_read_clock.sql first)");
} else if (readErr) {
  check("mark thread read", false, readErr.message);
} else {
  const { data: unreadAfter } = await sellerClient.rpc("my_unread_count");
  check("unread resets to 0 after read", unreadAfter === 0, `got ${unreadAfter}`);
}

// --- 11. Seller replies --------------------------------------------------
const { error: e10 } = await sellerClient.from("messages").insert({
  conversation_id: conv.id,
  sender_id: seller.user.id,
  body: "Yes, still available 🙂",
});
check("seller replied", !e10, e10?.message);
const { data: buyerUnread } = await buyerClient.rpc("my_unread_count");
check("buyer now has 1 unread", buyerUnread === 1, `got ${buyerUnread}`);

// --- 12. Seller response stats (0023 / RUN-16) ----------------------------
// The badge measures buyer→seller reply gaps over the last 90 days,
// ignoring replies slower than 48h. Probes first — SKIPs until
// RUN-THIS-IN-SUPABASE-16.sql has run.
const probeR = await sellerClient.rpc("seller_response_stats", {
  p_user_id: seller.user.id,
});
if (probeR.error && /does not exist|could not find/i.test(probeR.error.message)) {
  console.log(
    "  SKIP  0023 seller response stats (run RUN-THIS-IN-SUPABASE-16.sql)",
  );
} else if (probeR.error) {
  check("seller_response_stats callable", false, probeR.error.message);
} else {
  // A second thread (the stranger is the buyer — the same buyer on
  // the same listing would hit the unique thread index) with
  // controlled clocks:
  //   A buyer @ -100d → B seller @ -100d+30m  excluded: 90-day window
  //   C buyer @ -4d   → D seller @ -1d        excluded: 48h cap
  //   E buyer @ -60m  → F seller @ -30m       counted: exactly 30m
  // Plus the natural pair from steps 5+11 (the buyer's hello, the
  // seller's near-instant reply) → reply_count must be exactly 2,
  // which is also the proof that the window and cap exclusions held.
  const { data: conv2, error: cErr } = await strangerClient
    .from("conversations")
    .insert({
      listing_id: listing.id,
      buyer_id: stranger.user.id,
      seller_id: seller.user.id,
    })
    .select("id")
    .single();
  const MIN = 60e3;
  const DAY = 864e5;
  const at = (agoMs) => new Date(Date.now() - agoMs).toISOString();
  const say = async (client, senderId, created_at, body) => {
    const { error } = await client.from("messages").insert({
      conversation_id: conv2.id,
      sender_id: senderId,
      body,
      created_at,
    });
    return error;
  };
  const eA = await say(strangerClient, stranger.user.id, at(100 * DAY), "old ask");
  const eB = await say(sellerClient, seller.user.id, at(100 * DAY - 30 * MIN), "old reply");
  const eC = await say(strangerClient, stranger.user.id, at(4 * DAY), "slow ask");
  const eD = await say(sellerClient, seller.user.id, at(1 * DAY), "very slow reply");
  const eE = await say(strangerClient, stranger.user.id, at(60 * MIN), "recent ask");
  const eF = await say(sellerClient, seller.user.id, at(30 * MIN), "quick reply");
  check(
    "controlled reply pair inserted",
    !cErr && !eA && !eB && !eC && !eD && !eE && !eF,
    (cErr || eA || eB || eC || eD || eE || eF)?.message,
  );

  const { data: statsRows, error: sErr } = await sellerClient.rpc(
    "seller_response_stats",
    { p_user_id: seller.user.id },
  );
  const stats = Array.isArray(statsRows) ? statsRows[0] : statsRows;
  check(
    "only the two in-window replies count",
    !sErr && Number(stats?.reply_count) === 2,
    sErr?.message ?? JSON.stringify(stats),
  );
  const avg = Number(stats?.avg_minutes);
  check(
    "average reply time ≈ 15m (30m + ~0m)/2",
    Number.isFinite(avg) && avg >= 14 && avg <= 16,
    `got ${stats?.avg_minutes}`,
  );
}

// --- 13. send_first_message (0024 / RUN-17) -------------------------------
// Threads are born with their first message — Tony's fix for empty
// chats lingering after a mere click on "Chat with seller". Probes
// first — SKIPs until RUN-THIS-IN-SUPABASE-17.sql has run.
const probe17 = await buyerClient.rpc("send_first_message", {
  p_listing_id: "00000000-0000-0000-0000-000000000000",
  p_body: "probe",
});
if (
  probe17.error &&
  /does not exist|could not find/i.test(probe17.error.message)
) {
  console.log(
    "  SKIP  0024 send_first_message (run RUN-THIS-IN-SUPABASE-17.sql)",
  );
} else if (probe17.error && !/Listing not found/i.test(probe17.error.message)) {
  check("send_first_message probe", false, probe17.error.message);
} else {
  // A second listing keeps this section isolated from the thread
  // built in steps 3–12.
  const { data: listing2, error: l2Err } = await sellerClient
    .from("listings")
    .insert({
      user_id: seller.user.id,
      title: "TEST ONLY - rpc target",
      description: "temp",
      category: "Other",
      price: 500,
      status: "active",
    })
    .select("id")
    .single();
  check("second test listing created", !!listing2, l2Err?.message);

  if (listing2) {
    // The moderation trigger re-queues non-admin writes — grant the
    // seller momentary admin rights so the ad stays visible to the
    // buyer through public RLS, then revoke (test-stats trick).
    await svc.from("admin_users").insert({ user_id: seller.user.id });
    await sellerClient
      .from("listings")
      .update({ status: "active" })
      .eq("id", listing2.id);
    await svc.from("admin_users").delete().eq("user_id", seller.user.id);

    // 1. The first send creates the thread AND its message atomically.
    const { data: first, error: s1 } = await buyerClient.rpc(
      "send_first_message",
      { p_listing_id: listing2.id, p_body: "Is this still available?" },
    );
    const firstRow = Array.isArray(first) ? first[0] : first;
    const { data: msgs1 } = await buyerClient
      .from("messages")
      .select("id, sender_id, body")
      .eq("conversation_id", firstRow?.conversation_id ?? "");
    check(
      "first send creates the thread with its message",
      !s1 &&
        !!firstRow?.conversation_id &&
        msgs1?.length === 1 &&
        msgs1[0].sender_id === buyer.user.id &&
        msgs1[0].body === "Is this still available?",
      s1?.message ?? JSON.stringify(msgs1),
    );

    // 2. A second send reuses the SAME thread — no duplicates.
    const { data: second, error: s2 } = await buyerClient.rpc(
      "send_first_message",
      { p_listing_id: listing2.id, p_body: "Still interested!" },
    );
    const secondRow = Array.isArray(second) ? second[0] : second;
    const { count } = await buyerClient
      .from("messages")
      .select("id", { count: "exact", head: true })
      .eq("conversation_id", firstRow?.conversation_id ?? "");
    check(
      "second send reuses the thread",
      !s2 &&
        secondRow?.conversation_id === firstRow?.conversation_id &&
        count === 2,
      s2?.message ?? `message count ${count}`,
    );

    // 3. Whitespace-only messages are rejected (the popup disables
    //    its Send button; this is the server-side backstop).
    const { error: s3 } = await buyerClient.rpc("send_first_message", {
      p_listing_id: listing2.id,
      p_body: "   ",
    });
    check("empty message rejected", !!s3, s3?.message);

    // 4. A seller cannot message their own ad.
    const { error: s4 } = await sellerClient.rpc("send_first_message", {
      p_listing_id: listing2.id,
      p_body: "hello me",
    });
    check("self-chat rejected", !!s4, s4?.message);

    // 5. Anonymous visitors have no auth.uid() — no thread, no message.
    const anon17 = createClient(url, key);
    const { error: s5 } = await anon17.rpc("send_first_message", {
      p_listing_id: listing2.id,
      p_body: "anon says hi",
    });
    check("anon cannot send", !!s5, s5?.message);

    // 6. An unknown listing fails cleanly with the friendly error.
    const { error: s6 } = await buyerClient.rpc("send_first_message", {
      p_listing_id: "00000000-0000-0000-0000-000000000000",
      p_body: "hi",
    });
    check(
      "missing listing rejected",
      !!s6 && /Listing not found/.test(s6.message),
      s6?.message,
    );

    // The thread dies with the listing (both FKs cascade).
    await sellerClient.from("listings").delete().eq("id", listing2.id);
  }
}

// --- Cleanup: remove test listing + messages, then the throwaway
//     accounts themselves (conversations cascade with them) --------------
await sellerClient.from("listings").delete().eq("id", listing.id);
await sellerClient.from("messages").delete().eq("conversation_id", conv.id);
await buyerClient.auth.signOut();
await sellerClient.auth.signOut();
await strangerClient.auth.signOut();
// The accounts too — otherwise they pile up on Admin > Users
for (const uid of [buyer.user.id, seller.user.id, stranger.user.id])
  await svc.auth.admin.deleteUser(uid).catch(() => {});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
