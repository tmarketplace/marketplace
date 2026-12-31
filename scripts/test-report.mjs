// Quick report-system test: submit → read own → stranger can't see → cleanup.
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

// Two users
const admin = createClient(url, key);
const { data: a } = await admin.auth.signUp({
  email: `reporter-${stamp}@mailinator.com`,
  password: "TestPass123!",
});
const { data: b } = await admin.auth.signUp({
  email: `stranger-${stamp}@mailinator.com`,
  password: "TestPass123!",
});
const reporter = createClient(url, key, {
  global: { headers: { Authorization: `Bearer ${a.session.access_token}` } },
});
const stranger = createClient(url, key, {
  global: { headers: { Authorization: `Bearer ${b.session.access_token}` } },
});
check("users signed up", !!a?.session && !!b?.session);

// Reporter owns an ad (so the report can reference it, like the UI does)
const { data: listing } = await reporter
  .from("listings")
  .insert({
    user_id: a.user.id,
    title: "TEST ONLY - report target",
    description: "temp",
    category: "Other",
    price: 1000,
    status: "active",
  })
  .select("id")
  .single();
check("test listing created", !!listing);

// 1. Submit a report (exactly what ReportButton sends)
const { data: report, error: e1 } = await reporter
  .from("reports")
  .insert({
    reporter_id: a.user.id,
    listing_id: listing.id,
    reported_user_id: a.user.id,
    reason: "Scam or fraud",
    details: "automated test report",
  })
  .select("id, status")
  .single();
check("report submitted", !e1 && !!report, e1?.message);
check("report starts with status 'open'", report?.status === "open");

// 2. Reporter sees their own report
const { data: mine } = await reporter
  .from("reports")
  .select("id")
  .eq("id", report.id);
check("reporter can view own report", (mine?.length ?? 0) === 1);

// 3. Stranger cannot see it
const { data: theirs } = await stranger
  .from("reports")
  .select("id")
  .eq("id", report.id);
check("stranger cannot view report", (theirs?.length ?? 0) === 0);

// 4. Stranger cannot fake a report as someone else
const { error: e2 } = await stranger.from("reports").insert({
  reporter_id: a.user.id, // not their own id → must be rejected
  reason: "impersonation test",
});
check("cannot report as another user", !!e2, "(expected RLS violation)");

// Cleanup: deleting the listing cascades the report away
await reporter.from("listings").delete().eq("id", listing.id);
const { data: after } = await reporter
  .from("reports")
  .select("id")
  .eq("id", report.id);
check("cleanup removed test report", (after?.length ?? 0) === 0);

await reporter.auth.signOut();
await stranger.auth.signOut();

// The accounts too — otherwise they pile up on Admin > Users
const svc = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
for (const uid of [a.user.id, b.user.id])
  await svc.auth.admin.deleteUser(uid).catch(() => {});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
