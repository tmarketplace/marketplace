// Ad stats (0021) + profile views (0022): view/click counters on
// listings, the view counter on profiles, and who may bump them.
//
// The pure checks (payload validation, bot detection) always run.
// The listing database checks need bump_listing_stat() from
// RUN-THIS-IN-SUPABASE-14.sql; the profile checks need
// bump_profile_view() from RUN-THIS-IN-SUPABASE-15.sql. Both are
// probed first and SKIP cleanly until run (same pattern as
// test-premium's 0019/0020).
import { readFileSync } from "node:fs";

const env = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
for (const line of env.split(/\r?\n/)) {
  const m = line.match(/^([^#=]+)=(.*)$/);
  if (m) process.env[m[1].trim()] = m[2].trim();
}

const { createClient } = await import("@supabase/supabase-js");
const { isAdStatId, isAdStatKind, isBotUserAgent } = await import(
  "../src/lib/ad-stats.ts"
);
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const stamp = Date.now();

let pass = 0,
  fail = 0;
const check = (name, ok, extra = "") => {
  ok ? pass++ : fail++;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name} ${ok ? "" : extra}`);
};

const zero = "00000000-0000-0000-0000-000000000000";

// ---------------------------------------------------------------- pure ----
// Payload guard: only a real uuid + a known kind ever reaches the DB.
check(
  "stat id accepts a uuid",
  isAdStatId("123e4567-e89b-12d3-a456-426614174000"),
);
check(
  "stat id rejects junk",
  !isAdStatId("not-a-uuid") && !isAdStatId(42) && !isAdStatId(null),
  JSON.stringify([isAdStatId("not-a-uuid"), isAdStatId(42), isAdStatId(null)]),
);
check(
  "stat kinds: view, click and profile only",
  isAdStatKind("view") &&
    isAdStatKind("click") &&
    isAdStatKind("profile") &&
    !isAdStatKind("impression") &&
    !isAdStatKind(1),
);
check(
  "bots are recognised",
  isBotUserAgent("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)") &&
    isBotUserAgent("curl/8.4.0") &&
    isBotUserAgent(
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36",
    ) &&
    isBotUserAgent(null),
);
check(
  "real browsers pass",
  !isBotUserAgent(
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  ) &&
    !isBotUserAgent(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
    ) &&
    !isBotUserAgent(
      "Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
    ),
);

// ------------------------------------------------------------------ db ----
const svc = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// Probe: does bump_listing_stat() exist yet? (RUN-14 not run yet)
const probe = await svc.rpc("bump_listing_stat", { p_id: zero, p_kind: "view" });
if (probe.error && /does not exist|could not find/i.test(probe.error.message)) {
  console.log("  SKIP  0021 ad stats (run RUN-THIS-IN-SUPABASE-14.sql)");
} else if (probe.error) {
  check("bump_listing_stat callable", false, probe.error.message);
} else {
  const anon = createClient(url, key);
  const { data: u } = await anon.auth.signUp({
    email: `stats-${stamp}@mailinator.com`,
    password: "TestPass123!",
  });
  const owner = createClient(url, key, {
    global: { headers: { Authorization: `Bearer ${u.session.access_token}` } },
  });
  check("test user signed up", !!u?.session);

  // The seller's ad. Moderation may re-queue a brand-new signer, so the
  // service role pins it active — the state we actually want to test.
  const { data: listing } = await owner
    .from("listings")
    .insert({
      user_id: u.user.id,
      title: "TEST ONLY - ad stats target",
      description: "temp",
      category: "Other",
      price: 1000,
      status: "active",
    })
    .select("id")
    .single();
  check("test listing created", !!listing);
  // Publishing: moderate_listing() re-queues writes from untrusted
  // accounts (service role has no auth.uid(), so it is not admin
  // either). Same trick as test-notify: a moment of admin rights lets
  // the owner pin the ad active — removed again in the cleanup.
  await svc.from("admin_users").insert({ user_id: u.user.id });
  await owner.from("listings").update({ status: "active" }).eq("id", listing.id);

  // The function is SECURITY DEFINER with execute revoked from anon and
  // authenticated: only the server's service role may bump counters.
  const anonBump = await anon.rpc("bump_listing_stat", {
    p_id: listing.id,
    p_kind: "view",
  });
  check("anon cannot bump counters", !!anonBump.error, anonBump.error?.message);

  const ownerBump = await owner.rpc("bump_listing_stat", {
    p_id: listing.id,
    p_kind: "view",
  });
  check(
    "signed-in users cannot bump counters",
    !!ownerBump.error,
    ownerBump.error?.message,
  );

  const readCounts = async () => {
    const { data } = await owner
      .from("listings")
      .select("views_count, clicks_count, status")
      .eq("id", listing.id)
      .maybeSingle();
    return data;
  };

  const b1 = await svc.rpc("bump_listing_stat", {
    p_id: listing.id,
    p_kind: "view",
  });
  const r1 = await readCounts();
  check(
    "service role: view lands and the seller can read it",
    !b1.error && r1?.views_count === 1,
    b1.error?.message ?? JSON.stringify(r1),
  );

  await svc.rpc("bump_listing_stat", { p_id: listing.id, p_kind: "view" });
  const r2 = await readCounts();
  check("repeated views accumulate", r2?.views_count === 2, JSON.stringify(r2));

  await svc.rpc("bump_listing_stat", { p_id: listing.id, p_kind: "click" });
  const r3 = await readCounts();
  check(
    "click lands next to the views",
    r3?.clicks_count === 1 && r3?.views_count === 2,
    JSON.stringify(r3),
  );

  // Only 'active' ads count — a removed ad gets no stranger traffic.
  await svc.from("listings").update({ status: "removed" }).eq("id", listing.id);
  await svc.rpc("bump_listing_stat", { p_id: listing.id, p_kind: "view" });
  const r4 = await readCounts();
  check(
    "removed ad does not count",
    r4?.views_count === 2 && r4?.status === "removed",
    JSON.stringify(r4),
  );

  const oddKind = await svc.rpc("bump_listing_stat", {
    p_id: listing.id,
    p_kind: "impression",
  });
  const r5 = await readCounts();
  check(
    "unknown kind is a safe no-op",
    !oddKind.error && r5?.views_count === 2,
    oddKind.error?.message ?? JSON.stringify(r5),
  );

  const ghost = await svc.rpc("bump_listing_stat", {
    p_id: zero,
    p_kind: "view",
  });
  check("unknown uuid is a safe no-op", !ghost.error, ghost.error?.message);

  // -------------------------------------------------- 0022 profile views --
  // Own probe: the profile counter arrives with RUN-15, so these two
  // checks light up only after RUN-THIS-IN-SUPABASE-15.sql has run.
  const probeP = await svc.rpc("bump_profile_view", { p_id: zero });
  if (probeP.error && /does not exist|could not find/i.test(probeP.error.message)) {
    console.log("  SKIP  0022 profile views (run RUN-THIS-IN-SUPABASE-15.sql)");
  } else if (probeP.error) {
    check("bump_profile_view callable", false, probeP.error.message);
  } else {
    const anonP = await anon.rpc("bump_profile_view", { p_id: u.user.id });
    check("anon cannot bump profile views", !!anonP.error, anonP.error?.message);

    await svc.rpc("bump_profile_view", { p_id: u.user.id });
    await svc.rpc("bump_profile_view", { p_id: u.user.id });
    const { data: pv } = await owner
      .from("profiles")
      .select("views_count")
      .eq("id", u.user.id)
      .maybeSingle();
    check(
      "profile views land and the seller can read them",
      pv?.views_count === 2,
      JSON.stringify(pv),
    );
  }

  // Cleanup: the listing first, then the throwaway's admin rights and
  // account (admin_users cascades with the user anyway).
  await svc.from("listings").delete().eq("id", listing.id);
  const { data: after } = await owner
    .from("listings")
    .select("id")
    .eq("id", listing.id);
  check("cleanup removed test listing", (after?.length ?? 0) === 0);
  await owner.auth.signOut();
  await anon.auth.signOut();
  await svc.from("admin_users").delete().eq("user_id", u.user.id);
  try {
    await svc.auth.admin.deleteUser(u.user.id);
  } catch {
    // best effort — the listing is already gone
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
