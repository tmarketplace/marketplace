// Promote 2 test for the 0015_premium.sql powers:
//   launch-free defaults -> RLS / permission denials -> zero-price grants ->
//   stacking -> admin grant + audit -> Paystack settlement (service role,
//   idempotent + amount mismatch) -> free-slot / pack-credit / posting-fee
//   gate in the listings trigger -> my_posting_state -> cleanup + restore.
//
// Requires SUPABASE_SERVICE_ROLE_KEY in .env.local (it bootstraps a
// throwaway owner, then cleans up) — SKIPs otherwise. Also SKIPs until
// RUN-THIS-IN-SUPABASE-8.sql has been run in the Supabase SQL Editor.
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
const probe = await anon.from("payments").select("id");
if (
  probe.error &&
  /does not exist|could not find the table|schema cache/i.test(probe.error.message)
) {
  console.log(
    "  SKIP  run RUN-THIS-IN-SUPABASE-8.sql in the Supabase SQL Editor first",
  );
  await new Promise((r) => setTimeout(r, 250));
  process.exit(0);
}
check("payments table exists", !probe.error, probe.error?.message);

// --- 1. Three users sign up -------------------------------------------------
const signUp = async (label) => {
  const { data, error } = await anon.auth.signUp({
    email: `prem-${label}-${stamp}@mailinator.com`,
    password: "TestPass123!",
  });
  return { session: data?.session, error };
};
const oAuth = await signUp("owner");
const sAuth = await signUp("seller");
const xAuth = await signUp("other");
check(
  "3 users signed up",
  !oAuth.error && !sAuth.error && !xAuth.error &&
    oAuth.session && sAuth.session && xAuth.session,
  (oAuth.error || sAuth.error || xAuth.error)?.message,
);

const withToken = (s) =>
  createClient(url, key, {
    global: { headers: { Authorization: `Bearer ${s.access_token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
const o = withToken(oAuth.session); // owner
const s = withToken(sAuth.session); // ordinary seller
const x = withToken(xAuth.session); // another ordinary user
const svc = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const oId = oAuth.session.user.id;
const sId = sAuth.session.user.id;
const xId = xAuth.session.user.id;
const throwaway = [oId, sId, xId];

// Track what we dirty so cleanup can always restore it.
let feeCategory = null; // category whose post_fee_kobo we raise
// Live pricing row stashed before we force launch-free: prices the owner
// raised on /admin/payments — and their bank details — must survive this
// suite instead of being reset to zeros.
let stashedSettings = null;

try {
  // --- 2. Bootstrap O as owner (trusted service-role path) ------------------
  const { error: bootErr } = await svc
    .from("admin_staff")
    .insert({ user_id: oId, role: "owner", status: "active" });
  check("owner bootstrapped", !bootErr, bootErr?.message);

  // --- 3. Launch-free defaults are publicly readable ------------------------
  // Stash the live row first: if the owner has raised prices (or entered
  // bank details) on /admin/payments, force launch-free for this run and
  // put their exact values back in the finally block below.
  {
    const { data: liveRow, error: stashErr } = await svc
      .from("premium_settings").select("*").maybeSingle();
    if (!stashErr) {
      stashedSettings = liveRow ?? null;
      const { error: zeroErr } = await svc
        .from("premium_settings")
        .update({
          free_allowance: 0, featured_kobo: 0, pro_kobo: 0,
          pack_size: 10, pack_kobo: 0, updated_by: null,
        })
        .eq("id", stashedSettings?.id ?? 1);
      if (zeroErr) console.log("  WARN pricing not zeroed:", zeroErr.message);
    }
  }
  const pricing = (await anon.from("premium_settings").select("*")).data?.[0];
  check(
    "anon reads pricing (all ₦0, unlimited allowance)",
    pricing &&
      pricing.free_allowance === 0 &&
      pricing.featured_kobo === 0 &&
      pricing.pro_kobo === 0 &&
      pricing.pack_kobo === 0,
    JSON.stringify(pricing),
  );
  const cats = (await anon.from("categories").select("name, post_fee_kobo")).data ?? [];
  check(
    "every category posts free by default",
    cats.length > 0 && cats.every((c) => c.post_fee_kobo === 0),
    JSON.stringify(cats.slice(0, 3)),
  );

  // --- 4. Ordinary users cannot write the money tables directly -------------
  const badPay = await s
    .from("payments")
    .insert({ user_id: sId, reference: "HACKED", purpose: "pro_seller", amount_kobo: 1 });
  check("seller cannot insert payments directly", !!badPay.error, "(expected error)");
  const badEnt = await s
    .from("entitlements")
    .insert({ user_id: sId, kind: "pro_seller", quantity: 1 });
  check("seller cannot insert entitlements directly", !!badEnt.error, "(expected error)");

  // --- 5. Ordinary users cannot settle or grant -----------------------------
  const sSettle = await s.rpc("settle_payment_order", {
    p_reference: "TNL-none", p_amount_kobo: 0,
  });
  check("seller cannot settle payments", !!sSettle.error, sSettle.error?.message);
  const sGrant = await s.rpc("admin_grant_entitlement", {
    p_user_id: sId, p_kind: "pro_seller", p_days: 365,
  });
  check("seller cannot grant entitlements", !!sGrant.error, sGrant.error?.message);
  const sCore = await s.rpc("apply_entitlement_grant", {
    p_user_id: sId, p_kind: "pro_seller",
  });
  check("the grant core is not callable from the API at all",
    !!sCore.error, sCore.error?.message);
  const sGet = await s.rpc("admin_get_premium_settings");
  check("seller reads no admin pricing", sGet.data == null, JSON.stringify(sGet.data));
  const sSet = await s.rpc("admin_set_premium_settings", { p_pro_kobo: 1 });
  check("seller cannot change pricing", !!sSet.error, sSet.error?.message);

  // --- 6. Launch-free: every checkout grants immediately, no Paystack -------
  const proOrder = await s.rpc("create_payment_order", { p_purpose: "pro_seller" });
  check(
    "free Pro order grants instantly",
    proOrder.data?.status === "granted" && proOrder.data?.amount_kobo === 0,
    JSON.stringify(proOrder.data ?? proOrder.error),
  );
  const proEnt = (
    await s.from("entitlements").select("*").eq("kind", "pro_seller")
  ).data ?? [];
  check(
    "Pro entitlement created, expires ~30 days out",
    proEnt.length === 1 &&
      (new Date(proEnt[0].expires_at) - Date.now()) / 86400000 > 29 &&
      (new Date(proEnt[0].expires_at) - Date.now()) / 86400000 < 31,
    JSON.stringify(proEnt[0]),
  );
  const proOn = await anon.rpc("is_pro_seller", { p_user_id: sId });
  const proOff = await anon.rpc("is_pro_seller", { p_user_id: xId });
  check(
    "public badge check: seller is Pro, stranger is not",
    proOn.data === true && proOff.data === false,
    `${proOn.data} / ${proOff.data}`,
  );

  // A zero-kobo payment row still lands in the finance view as success.
  const proPays = (
    await svc.from("payments").select("*").eq("user_id", sId).eq("purpose", "pro_seller")
  ).data ?? [];
  check(
    "0-kobo order recorded as a successful payment",
    proPays.length === 1 && proPays[0].status === "success" && proPays[0].amount_kobo === 0,
    JSON.stringify(proPays[0]),
  );

  // --- 7. Ads: seller + stranger each create one ----------------------------
  const mkAd = async (client, uid, title, category = "Services") => {
    const { data, error } = await client
      .from("listings")
      .insert({
        user_id: uid, title, description: "premium test ad",
        category, price: 100, status: "active",
      })
      .select("id")
      .single();
    return { id: data?.id, error };
  };
  const ad1 = await mkAd(s, sId, "TEST ONLY - premium ad 1");
  const adX = await mkAd(x, xId, "TEST ONLY - premium other ad");
  check("seller creates an ad", !!ad1.id, ad1.error?.message);
  check("other user creates an ad", !!adX.id, adX.error?.message);

  // --- 8. Feature grants: free, on your own ad only -------------------------
  const featOwn = await s.rpc("create_payment_order", {
    p_purpose: "featured_ad", p_listing_id: ad1.id,
  });
  check(
    "free feature order grants instantly",
    featOwn.data?.status === "granted",
    JSON.stringify(featOwn.data ?? featOwn.error),
  );
  const adRow = (
    await svc.from("listings").select("featured_until").eq("id", ad1.id).maybeSingle()
  ).data;
  check(
    "listing marked featured ~30 days out",
    adRow?.featured_until &&
      (new Date(adRow.featured_until) - Date.now()) / 86400000 > 29 &&
      (new Date(adRow.featured_until) - Date.now()) / 86400000 < 31,
    JSON.stringify(adRow),
  );

  const featOthers = await s.rpc("create_payment_order", {
    p_purpose: "featured_ad", p_listing_id: adX.id,
  });
  check(
    "cannot feature someone else's ad",
    !!featOthers.error && /not yours/i.test(featOthers.error.message),
    featOthers.error?.message ?? "(no error)",
  );
  const badPurpose = await s.rpc("create_payment_order", { p_purpose: "free_pass" });
  check("unknown purpose refused", !!badPurpose.error, badPurpose.error?.message);

  // --- 9. Stacking: repeat purchases extend, never overlap ------------------
  await s.rpc("create_payment_order", { p_purpose: "pro_seller" });
  await s.rpc("create_payment_order", {
    p_purpose: "featured_ad", p_listing_id: ad1.id,
  });
  const proEnt2 = (
    await s.from("entitlements").select("expires_at").eq("kind", "pro_seller")
    .order("created_at")
  ).data ?? [];
  const proDays = proEnt2.length
    ? (new Date(proEnt2[proEnt2.length - 1].expires_at) - Date.now()) / 86400000
    : 0;
  check(
    "second Pro purchase stacks to ~60 days total",
    proEnt2.length === 2 && proDays > 59 && proDays < 61,
    `rows=${proEnt2.length} days=${proDays.toFixed(1)}`,
  );
  const adRow2 = (
    await svc.from("listings").select("featured_until").eq("id", ad1.id).maybeSingle()
  ).data;
  const featDays = adRow2?.featured_until
    ? (new Date(adRow2.featured_until) - Date.now()) / 86400000
    : 0;
  check(
    "second feature purchase stacks to ~60 days",
    featDays > 59 && featDays < 61,
    `days=${featDays.toFixed(1)}`,
  );

  // --- 10. RLS: money rows are per-user ------------------------------------
  const xOrder = await x.rpc("create_payment_order", { p_purpose: "pro_seller" });
  check("other user's free order grants", xOrder.data?.status === "granted",
    JSON.stringify(xOrder.data ?? xOrder.error));
  const sSeesX = (
    await s.from("payments").select("id").eq("user_id", xId)
  ).data ?? [];
  check("seller cannot see other users' payments", sSeesX.length === 0,
    `saw ${sSeesX.length}`);
  const sSeesOwn = (
    await s.from("payments").select("id").eq("user_id", sId)
  ).data ?? [];
  check("seller sees own payments", sSeesOwn.length > 0, `saw ${sSeesOwn.length}`);
  const xEntOnS = (
    await s.from("entitlements").select("id").eq("user_id", xId)
  ).data ?? [];
  check("seller cannot see other users' entitlements", xEntOnS.length === 0,
    `saw ${xEntOnS.length}`);

  // --- 11. Admin grant fallback + audit -------------------------------------
  const grant = await o.rpc("admin_grant_entitlement", {
    p_user_id: sId, p_kind: "pro_seller", p_days: 10,
  });
  check("owner grants Pro manually", !!grant.data?.entitlement_id,
    JSON.stringify(grant.data ?? grant.error));
  const grantPaid = (
    await s.from("entitlements").select("source").eq("kind", "pro_seller")
    .eq("source", "admin")
  ).data ?? [];
  check("manual grant recorded with source=admin", grantPaid.length === 1,
    `saw ${grantPaid.length}`);

  // --- 12. Settlement path (what the Paystack callback will call) -----------
  await o.rpc("admin_set_premium_settings", { p_featured_kobo: 50000 });
  const priced2 = await s.rpc("create_payment_order", {
    p_purpose: "featured_ad", p_listing_id: ad1.id,
  });
  check(
    "priced feature order on own ad is pending",
    priced2.data?.status === "pending" && priced2.data?.amount_kobo === 50000,
    JSON.stringify(priced2.data ?? priced2.error),
  );
  const ref = priced2.data?.reference;

  const mismatch = await svc.rpc("settle_payment_order", {
    p_reference: ref, p_amount_kobo: 1,
  });
  check("settle with wrong amount returns failed",
    mismatch.data?.status === "failed" && !!mismatch.data?.error,
    JSON.stringify(mismatch.data ?? mismatch.error));
  const failedRow = (
    await svc.from("payments").select("status").eq("reference", ref).maybeSingle()
  ).data;
  check("mismatched order marked failed", failedRow?.status === "failed",
    JSON.stringify(failedRow));

  // A fresh correct order settles cleanly and is idempotent.
  const ref2 = (
    await s.rpc("create_payment_order", {
      p_purpose: "featured_ad", p_listing_id: ad1.id,
    })
  ).data?.reference;
  const settled = await svc.rpc("settle_payment_order", {
    p_reference: ref2, p_amount_kobo: 50000,
    p_raw: { status: "success", test: true },
  });
  check("settle with correct amount succeeds",
    settled.data?.status === "success" && settled.data?.granted !== false,
    JSON.stringify(settled.data ?? settled.error));
  const again = await svc.rpc("settle_payment_order", {
    p_reference: ref2, p_amount_kobo: 50000,
  });
  check("settling twice is idempotent", again.data?.already === true,
    JSON.stringify(again.data ?? again.error));
  const unknown = await svc.rpc("settle_payment_order", {
    p_reference: "TNL-does-not-exist", p_amount_kobo: 0,
  });
  check("unknown reference refused", !!unknown.error, unknown.error?.message);

  // --- 13. Free-slot gate (allowance) ---------------------------------------
  // Strip the pack credits from step 14's earlier free pack grant if any,
  // then cap live ads at 2.
  await svc.from("entitlements").delete().eq("user_id", sId).eq("kind", "ad_allowance");
  await o.rpc("admin_set_premium_settings", { p_free_allowance: 2, p_pack_kobo: 77700 });

  const liveCount = async () =>
    (
      await svc.from("listings").select("id", { count: "exact", head: true })
        .eq("user_id", sId).in("status", ["active", "pending"])
    ).count ?? 0;

  check("seller has 1 live ad before the gate", (await liveCount()) === 1,
    `got ${await liveCount()}`);
  const ad2 = await mkAd(s, sId, "TEST ONLY - premium ad 2");
  check("2nd ad fits inside the free slot", !!ad2.id, ad2.error?.message);
  const ad3 = await mkAd(s, sId, "TEST ONLY - premium ad 3");
  check(
    "3rd ad blocked by the allowance",
    !ad3.id && /live ads/i.test(ad3.error?.message ?? ""),
    ad3.error?.message ?? "(no error)",
  );

  const stateBefore = await s.rpc("my_posting_state", { p_category: "Services" });
  check(
    "posting state: 2 used, 0 credits, needs payment",
    stateBefore.data?.used === 2 &&
      stateBefore.data?.credits === 0 &&
      stateBefore.data?.can_post === false &&
      stateBefore.data?.requires_payment === true,
    JSON.stringify(stateBefore.data),
  );

  // One manually granted credit lifts the gate...
  await o.rpc("admin_grant_entitlement", {
    p_user_id: sId, p_kind: "ad_allowance", p_quantity: 1,
  });
  const ad3b = await mkAd(s, sId, "TEST ONLY - premium ad 3b");
  check("granted credit lets the 3rd ad through", !!ad3b.id, ad3b.error?.message);
  const creditsLeft = (
    await s.from("entitlements").select("quantity").eq("kind", "ad_allowance")
  ).data ?? [];
  check(
    "the credit was consumed (quantity 0)",
    creditsLeft.length === 1 && creditsLeft[0].quantity === 0,
    JSON.stringify(creditsLeft),
  );

  // --- 14. Paid-pack gate: price a pack, buy it, consume a credit -----------
  // (pack price is already 77700 from step 13)
  const packOrder = await s.rpc("create_payment_order", { p_purpose: "ad_allowance" });
  check(
    "priced pack order is pending",
    packOrder.data?.status === "pending" && packOrder.data?.amount_kobo === 77700,
    JSON.stringify(packOrder.data ?? packOrder.error),
  );
  await svc.rpc("settle_payment_order", {
    p_reference: packOrder.data?.reference, p_amount_kobo: 77700,
  });
  const packEnt = (
    await s.from("entitlements").select("quantity").eq("kind", "ad_allowance")
    .gt("quantity", 0)
  ).data ?? [];
  check("settled pack credits the user (pack_size)",
    packEnt.length === 1 && packEnt[0].quantity === 10,
    JSON.stringify(packEnt));

  const ad4 = await mkAd(s, sId, "TEST ONLY - premium ad 4");
  check("pack credit lets another ad through", !!ad4.id, ad4.error?.message);

  // --- 15. Per-category posting fee -----------------------------------------
  // Strip the leftover pack credits first: with credits in hand the seller
  // could legitimately post anywhere, and this section is about the fee.
  await svc.from("entitlements").delete().eq("user_id", sId).eq("kind", "ad_allowance");
  // Never "Services": it doubles as the hardcoded free category below, so
  // pick the first category that isn't it. (cats[0] drifts with physical row
  // order — every UPDATE moves a row to the end of the heap — which made the
  // check at line ~446 run or skip at random and the total vary 55 vs 56.)
  feeCategory = cats.find((c) => c.name !== "Services")?.name ?? cats[0]?.name ?? null;
  await svc.from("categories")
    .update({ post_fee_kobo: 50000 }).eq("name", feeCategory);

  const feeState = await s.rpc("my_posting_state", { p_category: feeCategory });
  check(
    "posting state reports the fee and demands payment",
    feeState.data?.fee_kobo === 50000 &&
      feeState.data?.can_post === false &&
      feeState.data?.requires_payment === true,
    JSON.stringify(feeState.data),
  );

  const ad5 = await mkAd(s, sId, "TEST ONLY - premium ad 5", feeCategory);
  check(
    "posting into a paid category without paying fails",
    !ad5.id && /posting fee/i.test(ad5.error?.message ?? ""),
    ad5.error?.message ?? "(no error)",
  );

  const feeOrder = await s.rpc("create_payment_order", {
    p_purpose: "post_fee", p_category: feeCategory,
  });
  check(
    "posting-fee order priced from the category",
    feeOrder.data?.status === "pending" && feeOrder.data?.amount_kobo === 50000,
    JSON.stringify(feeOrder.data ?? feeOrder.error),
  );
  if (feeCategory !== "Services") {
    const freeFee = await s.rpc("create_payment_order", {
      p_purpose: "post_fee", p_category: "Services",
    });
    check("free category refuses a fee order",
      !!freeFee.error && /free to post/i.test(freeFee.error.message),
      freeFee.error?.message ?? "(no error)");
  }

  await svc.rpc("settle_payment_order", {
    p_reference: feeOrder.data?.reference, p_amount_kobo: 50000,
  });
  const ad5b = await mkAd(s, sId, "TEST ONLY - premium ad 5b", feeCategory);
  check("paid fee lets the ad through", !!ad5b.id, ad5b.error?.message);

  const paidFeeRows = (
    await svc.from("payments").select("consumed_at")
      .eq("reference", feeOrder.data?.reference)
  ).data ?? [];
  check("the fee payment was consumed by the post",
    !!paidFeeRows[0]?.consumed_at, JSON.stringify(paidFeeRows[0]));

  const ad5c = await mkAd(s, sId, "TEST ONLY - premium ad 5c", feeCategory);
  check(
    "one fee buys one post (second post fails)",
    !ad5c.id && /posting fee/i.test(ad5c.error?.message ?? ""),
    ad5c.error?.message ?? "(no error)",
  );

  // --- 16. Admin settings round-trip + audit --------------------------------
  const got = await o.rpc("admin_get_premium_settings");
  check(
    "owner reads back the pricing they set",
    got.data?.free_allowance === 2 &&
      got.data?.featured_kobo === 50000 &&
      got.data?.pack_kobo === 77700,
    JSON.stringify(got.data),
  );

  // Bank-transfer details (0017): set → publicly readable → blank clears.
  if (got.data && "bank_name" in got.data) {
    const bankSet = await o.rpc("admin_set_premium_settings", {
      p_bank_name: "Tonlists Test Bank",
      p_bank_account_number: "0123456789",
      p_bank_account_name: "Tonlists Ltd",
    });
    check(
      "bank details saved",
      bankSet.data?.bank_name === "Tonlists Test Bank" &&
        bankSet.data?.bank_account_number === "0123456789",
      JSON.stringify(bankSet.data ?? bankSet.error),
    );
    const pubBank = await anon
      .from("premium_settings")
      .select("bank_account_number")
      .eq("id", 1)
      .maybeSingle();
    check(
      "bank details publicly readable for the /pay page",
      pubBank.data?.bank_account_number === "0123456789",
      JSON.stringify(pubBank.data ?? pubBank.error),
    );
    const bankClear = await o.rpc("admin_set_premium_settings", {
      p_bank_name: "",
      p_bank_account_number: "",
      p_bank_account_name: "",
    });
    check(
      "blank clears bank details (transfer off)",
      bankClear.data?.bank_name === null &&
        bankClear.data?.bank_account_number === null &&
        bankClear.data?.bank_account_name === null,
      JSON.stringify(bankClear.data ?? bankClear.error),
    );
  } else {
    console.log("  SKIP  bank details (run RUN-THIS-IN-SUPABASE-10.sql)");
  }

  const audit = (await o.rpc("admin_audit_log", { p_limit: 200 })).data;
  check(
    "audit log holds settings.premium + payment.grant",
    Array.isArray(audit) &&
      audit.some((r) => r.action === "settings.premium") &&
      audit.some((r) => r.action === "payment.grant"),
    JSON.stringify(audit?.slice(0, 10).map((r) => r.action)),
  );

  // --- 17. Feature revoke (admin, days = 0) ---------------------------------
  const revoke = await o.rpc("admin_grant_entitlement", {
    p_user_id: sId, p_kind: "featured_ad", p_days: 0, p_listing_id: ad1.id,
  });
  check("owner revokes the feature", revoke.data?.revoked === true,
    JSON.stringify(revoke.data ?? revoke.error));
  const unfeatured = (
    await svc.from("listings").select("featured_until").eq("id", ad1.id).maybeSingle()
  ).data;
  check("listing no longer featured", unfeatured?.featured_until == null,
    JSON.stringify(unfeatured));

  // --- 17b. Product upgrade (0018): tiers, Top Ad, annual Pro, banner ------
  // The whole section SKIPs until RUN-THIS-IN-SUPABASE-11.sql has run —
  // detected through the new price keys on admin_get_premium_settings.
  // The finally block restores every price it dirties.
  const upgraded = !!got.data && "featured_7_kobo" in got.data;
  if (!upgraded) {
    console.log("  SKIP  0018 product upgrade (run RUN-THIS-IN-SUPABASE-11.sql)");
  } else {
    // Set every0018 price to a recognisable value...
    const setNew = await o.rpc("admin_set_premium_settings", {
      p_featured_7_kobo: 10000,
      p_featured_14_kobo: 20000,
      p_pro_annual_kobo: 150000,
      p_top_ad_kobo: 30000,
      p_top_ad_days: 14,
      p_banner_kobo: 250000,
    });
    check("admin_set saves every 0018 price", !setNew.error,
      setNew.error?.message);
    const got2 = await o.rpc("admin_get_premium_settings");
    check(
      "admin_get round-trips the 0018 price fields",
      got2.data?.featured_7_kobo === 10000 &&
        got2.data?.featured_14_kobo === 20000 &&
        got2.data?.pro_annual_kobo === 150000 &&
        got2.data?.top_ad_kobo === 30000 &&
        got2.data?.top_ad_days === 14 &&
        got2.data?.banner_kobo === 250000,
      JSON.stringify(got2.data),
    );

    // Featured tiers: each length at its own price, no-days = 30-day tier.
    const tier7 = await s.rpc("create_payment_order", {
      p_purpose: "featured_ad", p_listing_id: ad1.id, p_days: 7,
    });
    check(
      "7-day featured tier priced at featured_7_kobo",
      tier7.data?.status === "pending" &&
        tier7.data?.amount_kobo === 10000 &&
        tier7.data?.days === 7,
      JSON.stringify(tier7.data ?? tier7.error),
    );
    const tier14 = await s.rpc("create_payment_order", {
      p_purpose: "featured_ad", p_listing_id: ad1.id, p_days: 14,
    });
    check(
      "14-day featured tier priced at featured_14_kobo",
      tier14.data?.status === "pending" &&
        tier14.data?.amount_kobo === 20000 &&
        tier14.data?.days === 14,
      JSON.stringify(tier14.data ?? tier14.error),
    );
    const tier30 = await s.rpc("create_payment_order", {
      p_purpose: "featured_ad", p_listing_id: ad1.id,
    });
    check(
      "no days = the standard 30-day tier (featured_kobo)",
      tier30.data?.status === "pending" &&
        tier30.data?.amount_kobo === 50000 &&
        tier30.data?.days === 30,
      JSON.stringify(tier30.data ?? tier30.error),
    );
    const tierBad = await s.rpc("create_payment_order", {
      p_purpose: "featured_ad", p_listing_id: ad1.id, p_days: 10,
    });
    check(
      "odd featured length refused (7/14/30 only)",
      !!tierBad.error && /7, 14 or 30/.test(tierBad.error.message),
      tierBad.error?.message ?? "(no error)",
    );

    // Settling the 7-day tier must grant SEVEN days, not the old 30.
    const settled7 = await svc.rpc("settle_payment_order", {
      p_reference: tier7.data?.reference, p_amount_kobo: 10000,
    });
    check("7-day tier settles", settled7.data?.status === "success",
      JSON.stringify(settled7.data ?? settled7.error));
    const featRow = (
      await svc.from("listings").select("featured_until").eq("id", ad1.id).maybeSingle()
    ).data;
    const feat7Days = featRow?.featured_until
      ? (new Date(featRow.featured_until) - Date.now()) / 86400000
      : 0;
    check("grant used the bought length (~7 days, not 30)",
      feat7Days > 6 && feat7Days < 8, `days=${feat7Days.toFixed(1)}`);

    // Top Ad: priced from settings, duration from settings, own ad only.
    const topOrder = await s.rpc("create_payment_order", {
      p_purpose: "top_ad", p_listing_id: ad1.id,
    });
    check(
      "Top Ad order priced with the settings duration",
      topOrder.data?.status === "pending" &&
        topOrder.data?.amount_kobo === 30000 &&
        topOrder.data?.days === 14,
      JSON.stringify(topOrder.data ?? topOrder.error),
    );
    const topForeign = await s.rpc("create_payment_order", {
      p_purpose: "top_ad", p_listing_id: adX.id,
    });
    check(
      "cannot Top-Ad someone else's ad",
      !!topForeign.error && /not yours/i.test(topForeign.error.message),
      topForeign.error?.message ?? "(no error)",
    );
    const topSettled = await svc.rpc("settle_payment_order", {
      p_reference: topOrder.data?.reference, p_amount_kobo: 30000,
    });
    check("Top Ad settles", topSettled.data?.status === "success",
      JSON.stringify(topSettled.data ?? topSettled.error));
    const topRow = (
      await svc.from("listings").select("top_until").eq("id", ad1.id).maybeSingle()
    ).data;
    const topDaysLive = topRow?.top_until
      ? (new Date(topRow.top_until) - Date.now()) / 86400000
      : 0;
    check("listing top_until set ~14 days out",
      topDaysLive > 13 && topDaysLive < 15, `days=${topDaysLive.toFixed(1)}`);

    // Launch-free path: a ₦0 Top Ad grants instantly...
    await o.rpc("admin_set_premium_settings", { p_top_ad_kobo: 0 });
    const topFree = await s.rpc("create_payment_order", {
      p_purpose: "top_ad", p_listing_id: ad1.id,
    });
    check("free Top Ad grants instantly",
      topFree.data?.status === "granted" && topFree.data?.amount_kobo === 0,
      JSON.stringify(topFree.data ?? topFree.error));

    // ...and the admin can take it away again (days = 0).
    const topRevoke = await o.rpc("admin_grant_entitlement", {
      p_user_id: sId, p_kind: "top_ad", p_days: 0, p_listing_id: ad1.id,
    });
    check("owner revokes the Top Ad", topRevoke.data?.revoked === true,
      JSON.stringify(topRevoke.data ?? topRevoke.error));
    const topCleared = (
      await svc.from("listings").select("top_until").eq("id", ad1.id).maybeSingle()
    ).data;
    check("top_until cleared after revoke", topCleared?.top_until == null,
      JSON.stringify(topCleared));

    // Annual Pro: its own price, and the grant adds ~365 days on top of
    // whatever the seller already has (stacking, same as monthly).
    const annual = await s.rpc("create_payment_order", {
      p_purpose: "pro_seller", p_days: 365,
    });
    check(
      "annual Pro order priced at pro_annual_kobo",
      annual.data?.status === "pending" &&
        annual.data?.amount_kobo === 150000 &&
        annual.data?.days === 365,
      JSON.stringify(annual.data ?? annual.error),
    );
    const badPlan = await s.rpc("create_payment_order", {
      p_purpose: "pro_seller", p_days: 90,
    });
    check(
      "odd Pro length refused (30 or 365 only)",
      !!badPlan.error && /30 days/.test(badPlan.error.message),
      badPlan.error?.message ?? "(no error)",
    );
    const proMax = async () => {
      const { data } = await svc
        .from("entitlements")
        .select("expires_at").eq("user_id", sId).eq("kind", "pro_seller")
        .order("expires_at", { ascending: false })
        .limit(1);
      return data?.[0]?.expires_at ?? null;
    };
    const beforeAnnual = await proMax();
    await svc.rpc("settle_payment_order", {
      p_reference: annual.data?.reference, p_amount_kobo: 150000,
    });
    const afterAnnual = await proMax();
    const addedDays =
      beforeAnnual && afterAnnual
        ? (new Date(afterAnnual) - new Date(beforeAnnual)) / 86400000
        : 0;
    check("annual grant adds ~365 days of Pro",
      addedDays > 364 && addedDays < 366, `added=${addedDays.toFixed(1)}`);

    // Banner: priced, settles as money-in with NO entitlement (the admin
    // uploads the creative from /admin/banners), and a ₦0 order still
    // records the request.
    const banner = await s.rpc("create_payment_order", { p_purpose: "banner_ad" });
    check("banner order priced from settings",
      banner.data?.status === "pending" && banner.data?.amount_kobo === 250000,
      JSON.stringify(banner.data ?? banner.error));
    const bannerSettled = await svc.rpc("settle_payment_order", {
      p_reference: banner.data?.reference, p_amount_kobo: 250000,
    });
    check("banner settles with no entitlement granted",
      bannerSettled.data?.status === "success" &&
        bannerSettled.data?.granted === false,
      JSON.stringify(bannerSettled.data ?? bannerSettled.error));
    const bannerEnt = (
      await s.from("entitlements").select("id").eq("kind", "banner_ad")
    ).data ?? [];
    check("no banner entitlement row exists", bannerEnt.length === 0,
      `saw ${bannerEnt.length}`);
    await o.rpc("admin_set_premium_settings", { p_banner_kobo: 0 });
    const bannerFree = await s.rpc("create_payment_order", {
      p_purpose: "banner_ad",
    });
    check("free banner records the request without granting",
      bannerFree.data?.status === "granted" && bannerFree.data?.granted === false,
      JSON.stringify(bannerFree.data ?? bannerFree.error));
  }

  // --- 17c. Banner ownership (0019): the buyer sees their banner -------
  // SKIPs until RUN-THIS-IN-SUPABASE-12.sql has run — detected through
  // banners.buyer_id. This is what powers "Your banner ads" on /my-ads
  // (paid -> artwork being prepared -> live with an expiry countdown).
  // The banner rows are deleted here and swept again in finally.
  const bannerOwned = !(await svc
    .from("banners")
    .select("buyer_id, payment_id")
    .limit(1)).error;
  if (!bannerOwned) {
    console.log("  SKIP  0019 banner ownership (run RUN-THIS-IN-SUPABASE-12.sql)");
  } else {
    // s buys a banner. §17b left banner_kobo at ₦0, so this lands as
    // "granted" (already success); a priced order would be "pending"
    // and gets settled here — both shapes return a reference.
    const order17c = await s.rpc("create_payment_order", {
      p_purpose: "banner_ad",
    });
    check("0019 banner order created",
      !!order17c.data?.reference,
      JSON.stringify(order17c.data ?? order17c.error));
    if (order17c.data?.status === "pending") {
      await svc.rpc("settle_payment_order", {
        p_reference: order17c.data.reference,
        p_amount_kobo: order17c.data.amount_kobo ?? 0,
      });
    }
    const pay17c = (
      await svc
        .from("payments")
        .select("id, user_id, status, purpose")
        .eq("reference", order17c.data?.reference ?? "")
        .maybeSingle()
    ).data;
    check("0019 banner payment is success",
      pay17c?.status === "success" && pay17c?.purpose === "banner_ad",
      JSON.stringify(pay17c ?? null));

    // The admin (service role) uploads the creative linked to the
    // buyer and the payment. Paused, not publicly live — so only the
    // buyer's own RLS policy can expose it.
    const zero = "00000000-0000-0000-0000-000000000000";
    const up17c = await svc
      .from("banners")
      .insert({
        placement: "homepage",
        image_path: `test/banner-${stamp}.png`,
        status: "paused",
        start_at: new Date(Date.now() - 60000).toISOString(),
        end_at: new Date(Date.now() + 86400000).toISOString(),
        buyer_id: sId,
        payment_id: pay17c?.id ?? null,
        notes: "test-premium 17c",
      })
      .select("id")
      .maybeSingle();
    const bid17c = up17c.data?.id ?? zero;
    check("0019 creative uploaded with buyer + payment",
      !up17c.error && !!up17c.data?.id, up17c.error?.message);

    const buyerSee = await s
      .from("banners")
      .select("id, status, end_at")
      .eq("id", bid17c);
    check("buyer reads their own banner (paused = not public)",
      buyerSee.data?.length === 1,
      JSON.stringify(buyerSee.error ?? buyerSee.data));

    const strSee = await x.from("banners").select("id").eq("id", bid17c);
    check("another signed-in user cannot read it",
      (strSee.data ?? []).length === 0,
      JSON.stringify(strSee.error ?? strSee.data));

    const anonSee = await anon.from("banners").select("id").eq("id", bid17c);
    check("anon cannot read a paused banner",
      (anonSee.data ?? []).length === 0,
      JSON.stringify(anonSee.error ?? anonSee.data));

    const paySee = await s
      .from("payments")
      .select("id, purpose")
      .eq("id", pay17c?.id ?? zero);
    check("buyer reads the banner payment behind it",
      paySee.data?.length === 1 && paySee.data[0].purpose === "banner_ad",
      JSON.stringify(paySee.error ?? paySee.data));

    // The public policy must still expose live, unowned banners.
    const pub17c = await svc
      .from("banners")
      .insert({
        placement: "homepage",
        image_path: `test/live-${stamp}.png`,
        status: "active",
        start_at: new Date(Date.now() - 60000).toISOString(),
        end_at: new Date(Date.now() + 86400000).toISOString(),
      })
      .select("id")
      .maybeSingle();
    const pubId = pub17c.data?.id ?? zero;
    const anonLive = await anon.from("banners").select("id").eq("id", pubId);
    check("live unowned banner still public",
      anonLive.data?.length === 1,
      JSON.stringify(anonLive.error ?? anonLive.data));

    // 0020: admin delete = 'removed' — the row survives as a tombstone,
    // gone from every public page (the public policy only exposes
    // 'active') while the buyer keeps a truthful "Removed" card on
    // /my-ads instead of a misleading "artwork being prepared".
    // SKIPs until RUN-THIS-IN-SUPABASE-13.sql lifts the status check.
    const rm17c = await svc
      .from("banners")
      .insert({
        placement: "homepage",
        image_path: `test/removed-${stamp}.png`,
        status: "removed",
        start_at: new Date(Date.now() - 60000).toISOString(),
        end_at: new Date(Date.now() + 86400000).toISOString(),
        buyer_id: sId,
        payment_id: pay17c?.id ?? null,
        notes: "test-premium 17c removed",
      })
      .select("id")
      .maybeSingle();
    if (rm17c.error) {
      console.log("  SKIP  0020 banner removal (run RUN-THIS-IN-SUPABASE-13.sql)");
    } else {
      const rid = rm17c.data?.id ?? zero;
      const rmAnon = await anon.from("banners").select("id").eq("id", rid);
      check("removed banner invisible to anon (even in-window)",
        (rmAnon.data ?? []).length === 0,
        JSON.stringify(rmAnon.error ?? rmAnon.data));
      const rmStr = await x.from("banners").select("id").eq("id", rid);
      check("removed banner invisible to other users",
        (rmStr.data ?? []).length === 0,
        JSON.stringify(rmStr.error ?? rmStr.data));
      const rmOwn = await s.from("banners").select("id, status").eq("id", rid);
      check("buyer still reads their removed banner",
        rmOwn.data?.length === 1 && rmOwn.data[0].status === "removed",
        JSON.stringify(rmOwn.error ?? rmOwn.data));
      await svc.from("banners").delete().eq("id", rid);
    }

    await svc.from("banners").delete().in("id", [bid17c, pubId]);
  }
} finally {
  // --- 18. Cleanup: restore every setting we dirtied, remove everything -----
  if (feeCategory) {
    await svc.from("categories").update({ post_fee_kobo: 0 }).eq("name", feeCategory);
  }
  // Put the owner's pricing row back exactly as captured (raised prices,
  // pack size, the 0018 tier/Top/annual/banner prices, bank details) — or
  // the launch-free defaults when we never managed to stash one, which
  // also clears whatever this run set. Bank columns only exist after
  // RUN-THIS-IN-SUPABASE-10.sql and the 0018 prices only after RUN-11 —
  // probing keeps this restore from erroring on an older database.
  const bankCols = !(await svc
    .from("premium_settings")
    .select("bank_name")
    .limit(1)).error;
  const newCols = !(await svc
    .from("premium_settings")
    .select("featured_7_kobo")
    .limit(1)).error;
  const restore = stashedSettings
    ? {
        free_allowance: stashedSettings.free_allowance,
        featured_kobo: stashedSettings.featured_kobo,
        pro_kobo: stashedSettings.pro_kobo,
        pack_size: stashedSettings.pack_size,
        pack_kobo: stashedSettings.pack_kobo,
        updated_by: stashedSettings.updated_by,
      }
    : {
        free_allowance: 0, featured_kobo: 0, pro_kobo: 0,
        pack_size: 10, pack_kobo: 0, updated_by: null,
      };
  await svc.from("premium_settings").update({
    ...restore,
    ...(newCols
      ? stashedSettings
        ? {
            featured_7_kobo: stashedSettings.featured_7_kobo,
            featured_14_kobo: stashedSettings.featured_14_kobo,
            pro_annual_kobo: stashedSettings.pro_annual_kobo,
            top_ad_kobo: stashedSettings.top_ad_kobo,
            top_ad_days: stashedSettings.top_ad_days,
            banner_kobo: stashedSettings.banner_kobo,
          }
        : {
            featured_7_kobo: 0, featured_14_kobo: 0, pro_annual_kobo: 0,
            top_ad_kobo: 0, top_ad_days: 30, banner_kobo: 0,
          }
      : {}),
    ...(bankCols
      ? stashedSettings
        ? {
            bank_name: stashedSettings.bank_name,
            bank_account_number: stashedSettings.bank_account_number,
            bank_account_name: stashedSettings.bank_account_name,
          }
        : { bank_name: null, bank_account_number: null, bank_account_name: null }
      : {}),
  }).eq("id", stashedSettings?.id ?? 1);
  await svc.from("admin_audit_logs").delete().in("actor_id", throwaway);
  await svc.from("admin_staff").delete().in("user_id", throwaway);
  // 17c safety net: no test banner may outlive the run (real uploads
  // always live under admin/, never test/).
  await svc.from("banners").delete().like("image_path", "test/%");
  for (const c of [o, s, x]) await c.auth.signOut();
  for (const uid of throwaway) {
    await svc.auth.admin.deleteUser(uid).catch(() => {});
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
