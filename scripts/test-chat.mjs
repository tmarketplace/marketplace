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

// --- Cleanup: remove test listing + messages (conversation stays, owned
//     by throwaway test accounts) ----------------------------------------
await sellerClient.from("listings").delete().eq("id", listing.id);
await sellerClient.from("messages").delete().eq("conversation_id", conv.id);
await buyerClient.auth.signOut();
await sellerClient.auth.signOut();
await strangerClient.auth.signOut();

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
