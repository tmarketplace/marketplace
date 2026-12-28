// Promote 2 test for the B2 Paystack route handlers (verify-on-return,
// no webhook): spawns `next start` on a free port, then checks the HTTP
// surface end to end:
//   auth gates -> validation -> ₦0 grant without PAYSTACK_SECRET_KEY ->
//   priced order degrades to 503 -> callback redirect guards.
//
// Requires: a fresh `next build` (`.next/BUILD_ID`), the 0015 migration,
// and SUPABASE_SERVICE_ROLE_KEY in .env.local (throwaway user, cleaned
// up). SKIPs otherwise. When PAYSTACK_SECRET_KEY IS configured the two
// "not-configured" checks are swapped for live-key behaviour instead.
import { readFileSync, existsSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Load .env.local (node doesn't read it automatically)
const env = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
for (const line of env.split(/\r?\n/)) {
  const m = line.match(/^([^#=]+)=(.*)$/);
  if (m) process.env[m[1].trim()] = m[2].trim();
}

const skip = (why) => {
  console.log(`  SKIP  ${why}`);
  process.exit(0);
};

if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
  skip("fill SUPABASE_SERVICE_ROLE_KEY in .env.local first");
}
if (!existsSync(new URL("../.next/BUILD_ID", import.meta.url))) {
  skip("no .next build yet — run `next build` first");
}

const { createClient } = await import("@supabase/supabase-js");

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const hasPaystackKey = !!process.env.PAYSTACK_SECRET_KEY;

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
const skipCheck = (name, why) => console.log(`  SKIP  ${name} (${why})`);

const stamp = Date.now();
const anon = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const svc = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// --- 0. Has the migration been run? ----------------------------------------
const probe = await anon.from("payments").select("id");
if (
  probe.error &&
  /does not exist|could not find the table|schema cache/i.test(probe.error.message)
) {
  skip("run RUN-THIS-IN-SUPABASE-8.sql in the Supabase SQL Editor first");
}
check("payments table exists", !probe.error, probe.error?.message);

// --- 1. Throwaway buyer -----------------------------------------------------
const { data: signup, error: signupErr } = await anon.auth.signUp({
  email: `checkout-${stamp}@mailinator.com`,
  password: "TestPass123!",
});
const session = signup?.session;
check("throwaway buyer signed up", !signupErr && !!session, signupErr?.message);
const buyerId = session?.user?.id;
const token = session?.access_token;

// --- 2. Boot `next start` on a free port ------------------------------------
const ports = [3123, 3124, 3125];
let port = null;
for (const p of ports) {
  const taken = await fetch(`http://127.0.0.1:${p}/`, {
    signal: AbortSignal.timeout(1200),
  })
    .then(() => true)
    .catch(() => false);
  if (!taken) {
    port = p;
    break;
  }
}
if (!port) skip("ports 3123-3125 all in use");

const nextBin = fileURLToPath(new URL("../node_modules/next/dist/bin/next", import.meta.url));
const server = spawn(process.execPath, [nextBin, "start", "--port", String(port)], {
  cwd: fileURLToPath(new URL("..", import.meta.url)),
  env: process.env,
  stdio: ["ignore", "pipe", "pipe"],
});
const serverLog = [];
server.stdout.on("data", (d) => serverLog.push(String(d)));
server.stderr.on("data", (d) => serverLog.push(String(d)));

async function stopServer() {
  if (server.exitCode !== null) return;
  const exited = new Promise((r) => server.once("exit", r));
  server.kill();
  const t = setTimeout(() => {
    try {
      spawnSync("taskkill", ["/pid", String(server.pid), "/f", "/t"]);
    } catch {
      /* already gone */
    }
  }, 3000);
  await exited;
  clearTimeout(t);
}

const base = `http://127.0.0.1:${port}`;
let ready = false;
const deadline = Date.now() + 90000;
while (Date.now() < deadline) {
  if (server.exitCode !== null) break;
  try {
    const r = await fetch(base, { signal: AbortSignal.timeout(3000) });
    if (r.status) {
      ready = true;
      break;
    }
  } catch {
    /* not up yet */
  }
  await new Promise((r) => setTimeout(r, 400));
}
if (!ready) {
  console.log("  FAIL  next start never became ready");
  console.log(serverLog.join("").split("\n").slice(-25).join("\n"));
  await stopServer();
  process.exit(1);
}
check("next start serves the site", true);

// --- helpers ----------------------------------------------------------------
async function post(body, bearer) {
  const res = await fetch(`${base}/api/paystack/initialize`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
    },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}
async function get(path) {
  const res = await fetch(`${base}${path}`, { redirect: "manual" });
  return { status: res.status, location: res.headers.get("location") ?? "" };
}

let pricedOrderSet = false;
let stashedProKobo = null; // owner's pro_kobo, restored instead of 0
try {
  // Force pro_kobo to ₦0 for this run: §4 verifies the launch-free
  // instant grant, but the owner may have raised the price on
  // /admin/payments — stashed here, restored in the finally below.
  {
    const { data, error } = await svc
      .from("premium_settings").select("pro_kobo").eq("id", 1).maybeSingle();
    if (!error) {
      stashedProKobo = data ? Number(data.pro_kobo) : null;
      const { error: zeroErr } = await svc
        .from("premium_settings").update({ pro_kobo: 0 }).eq("id", 1);
      if (zeroErr) console.log("  WARN pro_kobo not zeroed:", zeroErr.message);
    }
  }

  // --- 3. Auth gates ---------------------------------------------------------
  let r = await post({ purpose: "pro_seller" });
  check("initialize without token -> 401", r.status === 401, `got ${r.status}`);

  r = await post({ purpose: "pro_seller" }, "not-a-real-token");
  check("initialize with junk token -> 401", r.status === 401, `got ${r.status}`);

  r = await post({ purpose: "free-money" }, token);
  check("initialize unknown purpose -> 400", r.status === 400, `got ${r.status}`);

  // --- 4. ₦0 grant (launch state) needs no Paystack key ----------------------
  r = await post({ purpose: "pro_seller" }, token);
  check(
    "free order grants immediately (200 granted)",
    r.status === 200 && r.json?.status === "granted" &&
      String(r.json?.reference ?? "").startsWith("TNL-"),
    JSON.stringify(r.json),
  );

  const paid = (
    await svc
      .from("payments")
      .select("status, amount_kobo, reference")
      .eq("user_id", buyerId)
      .eq("purpose", "pro_seller")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()
  ).data;
  check(
    "0-kobo payment recorded as success",
    paid?.status === "success" && paid?.amount_kobo === 0,
    JSON.stringify(paid),
  );

  // --- 5. RPC validation surfaces as 400 ------------------------------------
  r = await post({ purpose: "featured_ad" }, token);
  check(
    "featured_ad without listing -> 400",
    r.status === 400 && !!r.json?.error,
    JSON.stringify(r.json),
  );

  r = await post(
    { purpose: "featured_ad", listingId: "11111111-2222-4333-8444-555555555555" },
    token,
  );
  check(
    "featured_ad on someone else's ad -> 400",
    r.status === 400 && !!r.json?.error,
    JSON.stringify(r.json),
  );

  // --- 5b. days passthrough to the 4-arg create_payment_order (0018) --------
  // Gated on RUN-11: before it, the annual column doesn't exist and the
  // old 3-arg RPC would reject any call carrying p_days.
  {
    const { data: probeRow, error: probeErr } = await svc
      .from("premium_settings")
      .select("pro_annual_kobo")
      .eq("id", 1)
      .maybeSingle();
    if (probeErr || !probeRow) {
      console.log("  SKIP  days passthrough (run RUN-THIS-IN-SUPABASE-11.sql)");
    } else {
      const annualPrice = Number(probeRow.pro_annual_kobo ?? 0);
      r = await post({ purpose: "pro_seller", days: 365 }, token);
      // Priced orders come back as a /pay chooser (or granted at ₦0);
      // amount and days are asserted on the payment row below.
      const annualStarted =
        r.json?.status === "granted" ||
        (r.json?.status === "checkout" &&
          typeof r.json?.url === "string" &&
          r.json.url.startsWith("/pay/"));
      check(
        "days=365 reaches the server and starts the annual purchase",
        r.status === 200 && annualStarted,
        JSON.stringify(r.json),
      );
      const annRow = (
        await svc
          .from("payments")
          .select("days, amount_kobo")
          .eq("user_id", buyerId)
          .eq("purpose", "pro_seller")
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle()
      ).data;
      check(
        "annual order stored days=365 on the payment row",
        annRow?.days === 365 && annRow?.amount_kobo === annualPrice,
        JSON.stringify(annRow),
      );

      r = await post({ purpose: "pro_seller", days: 90 }, token);
      check(
        "days=90 rejected by the server (30/365 only)",
        r.status === 400 && !!r.json?.error,
        JSON.stringify(r.json),
      );
    }
  }

  // --- 6. Priced order: local /pay chooser by default, Paystack on request --
  const { error: priceErr } = await svc
    .from("premium_settings")
    .update({ pro_kobo: 50000 })
    .eq("id", 1);
  pricedOrderSet = !priceErr;
  check("raised pro price to ₦500 for the test", !priceErr, priceErr?.message);
  if (!priceErr) {
    r = await post({ purpose: "pro_seller" }, token);
    const chooserRef = r.json?.reference;
    check(
      "priced order -> local /pay chooser (no key needed)",
      r.status === 200 &&
        r.json?.status === "checkout" &&
        String(r.json?.url ?? "").startsWith(`/pay/${chooserRef}?back=`),
      JSON.stringify(r.json),
    );

    // The hub renders for the buyer…
    r = await get(`/pay/${chooserRef}`);
    check("pay hub renders", r.status === 200, String(r.status));

    // …and tells it whether card checkout exists (false without a key).
    const cfgRes = await fetch(`${base}/api/paystack/config`);
    const cfgBody = await cfgRes.json().catch(() => null);
    check(
      "config reports card availability",
      cfgRes.status === 200 && typeof cfgBody?.card === "boolean",
      JSON.stringify(cfgBody),
    );

    // Resuming the SAME order straight to Paystack keeps the old contract.
    if (hasPaystackKey) {
      skipCheck("resume without key -> 503", "PAYSTACK_SECRET_KEY is set");
    } else {
      r = await post({ reference: chooserRef, method: "paystack" }, token);
      check(
        "resume to Paystack without key -> 503 unavailable",
        r.status === 503 && r.json?.status === "unavailable",
        JSON.stringify(r.json),
      );
    }

    // Resume guards: junk never reaches Paystack, and a reference that
    // isn't yours reads as unknown (RLS) — the same answer as nonexistent.
    r = await post({ reference: "../etc/passwd", method: "paystack" }, token);
    check(
      "resume with malformed reference -> 400",
      r.status === 400,
      `got ${r.status}`,
    );
    r = await post({ reference: "TNL-notareal0000", method: "paystack" }, token);
    check(
      "resume with unknown reference -> 404",
      r.status === 404,
      `got ${r.status}`,
    );
  }

  // --- 7. Callback redirect guards (no webhook, verify-on-return) ------------
  r = await get("/api/paystack/callback");
  check(
    "callback without reference -> failed redirect",
    r.status === 302 && r.location.includes("payment=failed") &&
      r.location.includes("reason=bad-reference"),
    `${r.status} ${r.location}`,
  );

  r = await get(`/api/paystack/callback?reference=${encodeURIComponent("../etc/passwd")}`);
  check(
    "callback with malformed reference -> failed redirect",
    r.status === 302 && r.location.includes("reason=bad-reference"),
    `${r.status} ${r.location}`,
  );

  if (hasPaystackKey) {
    r = await get("/api/paystack/callback?reference=TNL-nonexistent000");
    check(
      "callback with unknown ref (live key) -> verify-failed redirect",
      r.status === 302 && r.location.includes("reason=verify-failed"),
      `${r.status} ${r.location}`,
    );
  } else {
    r = await get("/api/paystack/callback?reference=TNL-validformat000");
    check(
      "callback without key -> not-configured redirect",
      r.status === 302 && r.location.includes("reason=not-configured"),
      `${r.status} ${r.location}`,
    );
  }
} finally {
  // --- 8. Cleanup: restore pricing, remove throwaway, stop server ------------
  if (pricedOrderSet) {
    await svc.from("premium_settings")
      .update({ pro_kobo: stashedProKobo ?? 0 }).eq("id", 1);
  }
  await svc.from("admin_audit_logs").delete().eq("actor_id", buyerId);
  await svc.from("admin_staff").delete().eq("user_id", buyerId);
  await svc.auth.admin.deleteUser(buyerId).catch(() => {});
  await stopServer();
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
