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
} finally {
  // --- 18. Cleanup: restore every setting we dirtied, remove everything -----
  if (feeCategory) {
    await svc.from("categories").update({ post_fee_kobo: 0 }).eq("name", feeCategory);
  }
  // Put the owner's pricing row back exactly as captured (raised prices,
  // pack size, bank details) — or the launch-free defaults when we never
  // managed to stash one, which also clears whatever this run set. Bank
  // columns only exist after RUN-THIS-IN-SUPABASE-10.sql — probing keeps
  // this restore from erroring on a pre-0017 database.
  const bankCols = !(await svc
    .from("premium_settings")
    .select("bank_name")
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
  for (const c of [o, s, x]) await c.auth.signOut();
  for (const uid of throwaway) {
    await svc.auth.admin.deleteUser(uid).catch(() => {});
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
