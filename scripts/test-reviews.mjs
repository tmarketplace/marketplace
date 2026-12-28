// Seller ratings & reviews (0025): who can review, what the public
// sees, and the seller_rating() average — plus author-only edits.
//
// Probes for the reviews table first — SKIPs cleanly until
// RUN-THIS-IN-SUPABASE-18.sql has run (same pattern as the other
// RUN-gated files).
import { readFileSync } from "node:fs";

const env = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
for (const line of env.split(/\r?\n/)) {
  const m = line.match(/^([^#=]+)=(.*)$/);
  if (m) process.env[m[1].trim()] = m[2].trim();
}

const { createClient } = await import("@supabase/supabase-js");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const stamp = Date.now();

let pass = 0,
  fail = 0;
const check = (name, ok, extra = "") => {
  ok ? pass++ : fail++;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name} ${ok ? "" : extra}`);
};

const svc = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
// The anonymous client: proves what the PUBLIC sees (reviews are
// social proof) and calls seller_rating the way the site's own
// server components do — with the publishable key, not service.
const anon = createClient(url, key);

// average + count straight from the RPC (0025)
async function ratingOf(sellerId) {
  const { data, error } = await anon.rpc("seller_rating", {
    p_user_id: sellerId,
  });
  if (error) return { avg: NaN, count: -1, error: error.message };
  const row = Array.isArray(data) ? data[0] : data;
  return { avg: Number(row?.avg_rating), count: Number(row?.review_count) };
}

// Probe: does the reviews table exist yet? (RUN-18 not run yet).
// Plain select, NOT head:true — a HEAD request hides the 404 body.
const probe = await svc.from("reviews").select("id").limit(1);
if (probe.error && /does not exist|could not find/i.test(probe.error.message)) {
  console.log("  SKIP  0025 reviews (run RUN-THIS-IN-SUPABASE-18.sql)");
} else if (probe.error) {
  check("reviews readable", false, probe.error.message);
} else {
  // Four throwaway accounts: the seller plus three buyers — one who
  // chatted (reviews), one second reviewer (the average), one who
  // never chatted (the RLS gate).
  const signup = async (tag) => {
    const c = createClient(url, key);
    const { data } = await c.auth.signUp({
      email: `rev-${tag}-${stamp}@mailinator.com`,
      password: "TestPass123!",
    });
    const keyed = createClient(url, key, {
      global: { headers: { Authorization: `Bearer ${data.session.access_token}` } },
    });
    return { keyed, user: data.user };
  };
  const seller = await signup("seller");
  const buyer1 = await signup("b1");
  const buyer2 = await signup("b2");
  const buyer3 = await signup("b3");
  check(
    "four test users signed up",
    !!seller.user && !!buyer1.user && !!buyer2.user && !!buyer3.user,
  );

  // The ad under discussion (status is irrelevant to reviews).
  const { data: listing } = await seller.keyed
    .from("listings")
    .insert({
      user_id: seller.user.id,
      title: "TEST ONLY - review target",
      description: "temp",
      category: "Other",
      price: 1000,
      status: "active",
    })
    .select("id")
    .single();
  check("test listing created", !!listing);

  // A real thread with at least one message = "chatted" (the insert
  // policy requires both; RUN-17 guarantees every thread has messages).
  async function chatWith(buyer) {
    const { data: conv } = await buyer.keyed
      .from("conversations")
      .insert({
        listing_id: listing.id,
        buyer_id: buyer.user.id,
        seller_id: seller.user.id,
      })
      .select("id")
      .single();
    if (!conv) return false;
    const { error } = await buyer.keyed.from("messages").insert({
      conversation_id: conv.id,
      sender_id: buyer.user.id,
      body: "Hello! Is this still available?",
    });
    return !error;
  }
  check("buyer1 chatted with the seller", await chatWith(buyer1));
  check("buyer2 chatted with the seller", await chatWith(buyer2));

  // 1. A buyer who chatted writes their review — exactly what the
  //    profile-page form does.
  const { data: mine, error: e1 } = await buyer1.keyed
    .from("reviews")
    .insert({
      seller_id: seller.user.id,
      reviewer_id: buyer1.user.id,
      rating: 5,
      body: "Smooth deal, recommended.",
    })
    .select("id")
    .single();
  check("a buyer who chatted can review", !e1 && !!mine, e1?.message);
  const b1Id = mine?.id;

  // 2. Reviews are public social proof — an anonymous visitor sees it.
  const { data: pub } = await anon
    .from("reviews")
    .select("rating")
    .eq("seller_id", seller.user.id);
  check("reviews are publicly readable", (pub?.length ?? 0) === 1);

  // 3. The compact pill's numbers after one review.
  const r1 = await ratingOf(seller.user.id);
  check(
    "seller_rating reflects a single 5★ review",
    r1.avg === 5 && r1.count === 1,
    `avg=${r1.avg} count=${r1.count} ${r1.error ?? ""}`,
  );

  // 4. A second buyer's review joins the average (5 + 3 = 4).
  const { error: e2 } = await buyer2.keyed.from("reviews").insert({
    seller_id: seller.user.id,
    reviewer_id: buyer2.user.id,
    rating: 3,
    body: "Decent.",
  });
  const r2 = await ratingOf(seller.user.id);
  check(
    "a second review averages in (4, 2)",
    !e2 && r2.avg === 4 && r2.count === 2,
    `${e2?.message ?? ""} avg=${r2.avg} count=${r2.count}`,
  );

  // 5. One review per buyer-seller pair.
  const { error: dupErr } = await buyer1.keyed.from("reviews").insert({
    seller_id: seller.user.id,
    reviewer_id: buyer1.user.id,
    rating: 1,
    body: "Trying twice.",
  });
  check("duplicate review rejected", !!dupErr, dupErr?.message);

  // 6. A buyer who never chatted cannot review — RLS.
  const { error: rlsErr } = await buyer3.keyed.from("reviews").insert({
    seller_id: seller.user.id,
    reviewer_id: buyer3.user.id,
    rating: 5,
    body: "Never spoke to them.",
  });
  check("a buyer who never chatted cannot review", !!rlsErr, rlsErr?.message);

  // 7. The seller cannot review themselves.
  const { error: selfErr } = await seller.keyed.from("reviews").insert({
    seller_id: seller.user.id,
    reviewer_id: seller.user.id,
    rating: 5,
    body: "Self-praise.",
  });
  check("self-review blocked", !!selfErr, selfErr?.message);

  // 8. Anonymous visitors have no uid — a forged review is stopped.
  const { error: anonErr } = await anon.from("reviews").insert({
    seller_id: seller.user.id,
    reviewer_id: buyer1.user.id,
    rating: 5,
    body: "Forged.",
  });
  check("anon cannot review", !!anonErr, anonErr?.message);

  // Now buyer3 gets a real thread — so the next failure can only be
  // the 1–5 rating check, not the eligibility policy.
  check("buyer3 chatted with the seller", await chatWith(buyer3));
  const { error: rangeErr } = await buyer3.keyed.from("reviews").insert({
    seller_id: seller.user.id,
    reviewer_id: buyer3.user.id,
    rating: 7,
    body: "Off the scale.",
  });
  check(
    "rating outside 1–5 rejected",
    !!rangeErr && /check constraint/i.test(rangeErr.message),
    rangeErr?.message,
  );

  // 9. The author can edit (5 → 4 moves the average to 3.5).
  const { data: upd, error: editErr } = await buyer1.keyed
    .from("reviews")
    .update({ rating: 4, body: "Edited: still good." })
    .eq("id", b1Id)
    .select("id");
  const r3 = await ratingOf(seller.user.id);
  check(
    "author can edit their review (avg 3.5, 2)",
    !editErr && (upd?.length ?? 0) === 1 && r3.avg === 3.5 && r3.count === 2,
    `${editErr?.message ?? ""} rows=${upd?.length} avg=${r3.avg} count=${r3.count}`,
  );

  // 10. Nobody else can touch it — deletes and updates filter by
  //     RLS, so they come back empty rather than erroring.
  const { data: attackUpd } = await buyer2.keyed
    .from("reviews")
    .update({ rating: 1 })
    .eq("id", b1Id)
    .select("id");
  const { data: attackDel } = await buyer2.keyed
    .from("reviews")
    .delete()
    .eq("id", b1Id)
    .select("id");
  const { data: intact } = await svc
    .from("reviews")
    .select("rating")
    .eq("id", b1Id)
    .maybeSingle();
  check(
    "stranger cannot edit or delete your review",
    (attackUpd?.length ?? -1) === 0 &&
      (attackDel?.length ?? -1) === 0 &&
      Number(intact?.rating) === 4,
    `upd=${attackUpd?.length} del=${attackDel?.length} rating=${intact?.rating}`,
  );

  // 11. The author can delete their own review (buyer2's remains).
  const { error: delErr } = await buyer1.keyed
    .from("reviews")
    .delete()
    .eq("id", b1Id);
  const r4 = await ratingOf(seller.user.id);
  check(
    "author can delete their review (count drops to 1)",
    !delErr && r4.count === 1 && r4.avg === 3,
    `${delErr?.message ?? ""} avg=${r4.avg} count=${r4.count}`,
  );

  // Cleanup: the throwaway accounts take their reviews, threads,
  // messages and profiles with them (FK cascades).
  for (const c of [seller, buyer1, buyer2, buyer3]) {
    try {
      await c.keyed.auth.signOut();
    } catch {
      // best effort
    }
  }
  await anon.auth.signOut();
  await svc.from("listings").delete().eq("id", listing.id);
  for (const u of [seller.user, buyer1.user, buyer2.user, buyer3.user]) {
    try {
      await svc.auth.admin.deleteUser(u.id);
    } catch {
      // best effort — every row they owned is already gone
    }
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
