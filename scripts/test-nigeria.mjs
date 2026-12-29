// "Beat Jiji in Yaba" (0026): swap deals, the three-way condition and
// campus/landmark proximity tags.
//
// Probes listings.deal_type first — SKIPs cleanly until
// RUN-THIS-IN-SUPABASE-19.sql has run (same pattern as the other
// RUN-gated files; a missing column surfaces as either "does not
// exist" or "could not find ... in the schema cache").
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

// Probe: has RUN-19 added deal_type yet? Plain select, NOT head:true —
// a HEAD request hides the 404 body.
const probe = await svc.from("listings").select("deal_type").limit(1);
if (probe.error && /does not exist|could not find/i.test(probe.error.message)) {
  console.log("  SKIP  0026 swap/condition/landmarks (run RUN-THIS-IN-SUPABASE-19.sql)");
} else if (probe.error) {
  check("deal_type readable", false, probe.error.message);
} else {
  // Two throwaway accounts: the ad's owner and a curious stranger.
  const signup = async (tag) => {
    const c = createClient(url, key);
    const { data } = await c.auth.signUp({
      email: `ng-${tag}-${stamp}@mailinator.com`,
      password: "TestPass123!",
    });
    const keyed = createClient(url, key, {
      global: { headers: { Authorization: `Bearer ${data.session.access_token}` } },
    });
    return { keyed, user: data.user };
  };
  const owner = await signup("owner");
  const stranger = await signup("stranger");
  check("two test users signed up", !!owner.user && !!stranger.user);

  const anon = createClient(url, key);

  // Minimal listing shape — every row below is deleted at the end.
  const baseAd = {
    user_id: owner.user.id,
    title: "TEST ONLY - yaba batch",
    description: "temp",
    category: "Other",
    price: 1000,
    status: "active",
  };
  const tryInsert = (row) =>
    owner.keyed
      .from("listings")
      .insert(row)
      .select("id, deal_type, price, condition")
      .single();

  // ---- deal_type + price rules (0026) ------------------------------
  const sale = await tryInsert({ ...baseAd, title: "TEST ONLY - sale default" });
  check(
    "a plain insert defaults to deal_type=sale",
    !sale.error && sale.data?.deal_type === "sale",
    sale.error?.message,
  );

  const noPrice = await tryInsert({
    ...baseAd,
    title: "TEST ONLY - sale without price",
    price: null,
  });
  check("a sale ad without a price is rejected", !!noPrice.error, noPrice.error?.message);

  const swap = await tryInsert({
    ...baseAd,
    title: "TEST ONLY - pure swap",
    price: null,
    deal_type: "swap",
  });
  check(
    "a swap ad with no price (straight barter) is accepted",
    !swap.error && swap.data?.price === null,
    swap.error?.message,
  );

  const swapCash = await tryInsert({
    ...baseAd,
    title: "TEST ONLY - swap with cash wanted",
    price: 5000,
    deal_type: "swap",
  });
  check(
    "a swap ad may ask for cash on top",
    !swapCash.error && swapCash.data?.price === 5000,
    swapCash.error?.message,
  );

  const swapNeg = await tryInsert({
    ...baseAd,
    title: "TEST ONLY - swap negative cash",
    price: -5,
    deal_type: "swap",
  });
  check("a negative cash-wanted price is rejected", !!swapNeg.error, swapNeg.error?.message);

  const barter = await tryInsert({
    ...baseAd,
    title: "TEST ONLY - bogus deal type",
    deal_type: "barter",
  });
  check("only 'sale' or 'swap' are valid deal types", !!barter.error, barter.error?.message);

  // ---- condition: three values in, legacy values out (0026) --------
  for (const value of ["brand_new", "foreign_used", "locally_used"]) {
    const r = await tryInsert({ ...baseAd, title: `TEST ONLY - ${value}`, condition: value });
    check(`condition '${value}' is accepted`, !r.error, r.error?.message);
  }
  const legacy = await tryInsert({
    ...baseAd,
    title: "TEST ONLY - legacy condition",
    condition: "new",
  });
  check("the old 'new' condition value is rejected (relabelled)", !!legacy.error, legacy.error?.message);

  // ---- landmarks seed + visibility (0026) --------------------------
  const { data: seed, error: seedErr } = await svc
    .from("landmarks")
    .select("name");
  const names = (seed ?? []).map((l) => l.name);
  check(
    "landmarks seeded (>= 3, Yaba trio present)",
    !seedErr && names.length >= 3 &&
      ["UNILAG Main Gate", "YabaTech", "FCE Akoka"].every((n) => names.includes(n)),
    seedErr?.message,
  );

  const { data: anonLms, error: anonLmErr } = await anon
    .from("landmarks")
    .select("id, name");
  check(
    "anyone can read the landmark list (post form / filters)",
    !anonLmErr && (anonLms?.length ?? 0) > 0,
    anonLmErr?.message,
  );

  const { error: writeLmErr } = await owner.keyed
    .from("landmarks")
    .insert({ name: `TEST ONLY - landmark ${stamp}` });
  check("the landmark list is not client-writable", !!writeLmErr, writeLmErr?.message);

  // ---- tagging your own ad (0026) ----------------------------------
  const ad = await tryInsert({ ...baseAd, title: "TEST ONLY - tagged ad" });
  check("tagged test ad created", !!ad.data?.id, ad.error?.message);
  const lmId = anonLms?.[0]?.id;

  if (ad.data?.id && lmId) {
    const { error: tagErr } = await owner.keyed.from("listing_landmarks").insert({
      listing_id: ad.data.id,
      landmark_id: lmId,
    });
    check("the owner can tag their own ad", !tagErr, tagErr?.message);

    const { data: tagRead, error: tagReadErr } = await anon
      .from("listing_landmarks")
      .select("listing_id, landmark_id")
      .eq("listing_id", ad.data.id);
    check(
      "ad tags are publicly readable (ad page chips)",
      !tagReadErr && (tagRead?.length ?? 0) === 1,
      tagReadErr?.message,
    );

    const { error: forgeErr } = await stranger.keyed.from("listing_landmarks").insert({
      listing_id: ad.data.id,
      landmark_id: lmId,
    });
    check("a stranger cannot tag someone else's ad", !!forgeErr, forgeErr?.message);

    const { error: anonTagErr } = await anon.from("listing_landmarks").insert({
      listing_id: ad.data.id,
      landmark_id: lmId,
    });
    check("anon cannot tag ads", !!anonTagErr, anonTagErr?.message);

    // The /listings "Near …" filter is this two-step lookup.
    const { data: onlyThis, error: filterErr } = await anon
      .from("listing_landmarks")
      .select("listing_id")
      .eq("landmark_id", lmId);
    check(
      "the landmark filter resolves to exactly the tagged ad",
      !filterErr &&
        (onlyThis ?? []).length === 1 &&
        onlyThis[0].listing_id === ad.data.id,
      filterErr?.message,
    );

    // Tags die with the ad (FK cascade).
    await svc.from("listings").delete().eq("id", ad.data.id);
    const { data: left } = await svc
      .from("listing_landmarks")
      .select("listing_id")
      .eq("listing_id", ad.data.id);
    check("deleting the ad removes its tags (cascade)", (left?.length ?? 0) === 0);
  } else {
    check("owner can tag their own ad", false, "missing ad or landmark");
    check("ad tags are publicly readable (ad page chips)", false, "missing ad or landmark");
    check("a stranger cannot tag someone else's ad", false, "missing ad or landmark");
    check("anon cannot tag ads", false, "missing ad or landmark");
    check("the landmark filter resolves to exactly the tagged ad", false, "missing ad or landmark");
    check("deleting the ad removes its tags (cascade)", false, "missing ad or landmark");
  }

  // Cleanup: every test listing (cascade takes their tags), then the
  // throwaway accounts.
  await svc
    .from("listings")
    .delete()
    .like("title", "TEST ONLY -%");
  await owner.keyed.auth.signOut();
  await stranger.keyed.auth.signOut();
  await anon.auth.signOut();
  for (const u of [owner.user, stranger.user]) {
    try {
      await svc.auth.admin.deleteUser(u.id);
    } catch {
      // best effort — every row they owned is already gone
    }
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
