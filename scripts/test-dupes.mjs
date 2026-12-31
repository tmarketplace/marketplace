// Duplicate-photo protection test: cross-user visibility, same-user warning,
// RLS privacy, and the "fresh photo is allowed" path.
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

let pass = 0;
let fail = 0;
const check = (name, ok, extra = "") => {
  ok ? pass++ : fail++;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name} ${ok ? "" : extra}`);
};

// Two users
const anon = createClient(url, key);
const { data: a } = await anon.auth.signUp({
  email: `dupe-a-${stamp}@mailinator.com`,
  password: "TestPass123!",
});
const { data: b } = await anon.auth.signUp({
  email: `dupe-b-${stamp}@mailinator.com`,
  password: "TestPass123!",
});
check("2 users signed up", !!a?.session && !!b?.session);

const userA = createClient(url, key, {
  global: { headers: { Authorization: `Bearer ${a.session.access_token}` } },
});
const userB = createClient(url, key, {
  global: { headers: { Authorization: `Bearer ${b.session.access_token}` } },
});

// Synthetic fingerprints (shape matches the browser: "WxH:bits").
// Unique per run so re-runs don't collide with rows from earlier runs.
const tail = stamp.toString(16).padStart(12, "0");
const HASH_ONE = `1024x768:${"01".repeat(26)}${tail}`;
const HASH_TWO = `800x600:${"10".repeat(26)}${tail}`;

// 1. Fresh hash → nobody owns it → upload allowed
const { data: freshOwner, error: e1 } = await userA.rpc("photo_owner", {
  p_hash: HASH_TWO,
});
check("fresh photo returns null (upload allowed)", !e1 && freshOwner === null, e1?.message);

// 2. User A registers a photo fingerprint
const { error: e2 } = await userA.from("photos").insert({
  owner_id: a.user.id,
  hash: HASH_ONE,
});
check("user A can record their photo hash", !e2, e2?.message);

// 3. Same user re-uploads → sees themselves → WARNING path (allowed)
const { data: ownerA } = await userA.rpc("photo_owner", { p_hash: HASH_ONE });
check("same user sees their own fingerprint", ownerA === a.user.id, `got ${ownerA}`);

// 4. Different user tries the same photo → sees A → BLOCKED path
const { data: ownerB } = await userB.rpc("photo_owner", { p_hash: HASH_ONE });
check("other user is blocked by A's fingerprint", ownerB === a.user.id, `got ${ownerB}`);

// 5. RLS: B cannot browse A's photo rows directly
const { data: bSees } = await userB.from("photos").select("id, owner_id");
const leaked = (bSees ?? []).some((r) => r.owner_id === a.user.id);
check("stranger cannot list other users' photo rows", !leaked, JSON.stringify(bSees));

// 6. RLS: B cannot forge a row claiming to be A
const { error: e6 } = await userB.from("photos").insert({
  owner_id: a.user.id,
  hash: `forged-${stamp}`,
});
check("cannot forge another user's photo record", !!e6, "(expected RLS violation)");

// 7. B records their own different photo → A sees B as owner
const { error: e7 } = await userB.from("photos").insert({
  owner_id: b.user.id,
  hash: HASH_TWO,
});
check("user B can record their own photo", !e7, e7?.message);
const { data: ownerTwo } = await userA.rpc("photo_owner", { p_hash: HASH_TWO });
check("A sees B as owner of B's photo", ownerTwo === b.user.id, `got ${ownerTwo}`);

await userA.auth.signOut();
await userB.auth.signOut();

// The accounts too — otherwise they pile up on Admin > Users
const svc = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
for (const uid of [a.user.id, b.user.id])
  await svc.auth.admin.deleteUser(uid).catch(() => {});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
