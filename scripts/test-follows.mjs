// Follow sellers (0022): who may follow, unfollow, and read counts.
//
// Probes for the follows table first — SKIPs cleanly until
// RUN-THIS-IN-SUPABASE-15.sql has run (same pattern as the other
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

const followerCount = async (sellerId) => {
  const { count, error } = await svc
    .from("follows")
    .select("follower_id", { count: "exact", head: true })
    .eq("seller_id", sellerId);
  if (error) return -1;
  return count ?? 0;
};

// Probe: does the follows table exist yet? (RUN-15 not run yet).
// Plain select, NOT head:true — a HEAD request hides the 404 body,
// so the missing-table error would come back as error: null.
const probe = await svc.from("follows").select("follower_id").limit(1);
if (probe.error && /does not exist|could not find/i.test(probe.error.message)) {
  console.log("  SKIP  0022 follows (run RUN-THIS-IN-SUPABASE-15.sql)");
} else if (probe.error) {
  check("follows readable", false, probe.error.message);
} else {
  // Two throwaway accounts: A follows seller B.
  const signup = async (tag) => {
    const c = createClient(url, key);
    const { data } = await c.auth.signUp({
      email: `follow-${tag}-${stamp}@mailinator.com`,
      password: "TestPass123!",
    });
    const keyed = createClient(url, key, {
      global: { headers: { Authorization: `Bearer ${data.session.access_token}` } },
    });
    return { keyed, user: data.user };
  };
  const A = await signup("a");
  const B = await signup("b");
  check("two test users signed up", !!A.user && !!B.user);

  // 1. A follows B — exactly what the Follow button does.
  const { error: followErr } = await A.keyed
    .from("follows")
    .insert({ follower_id: A.user.id, seller_id: B.user.id });
  check("a user can follow a seller", !followErr, followErr?.message);
  check(
    "the follower count shows for everyone",
    (await followerCount(B.user.id)) === 1,
  );

  // 2. The primary key makes double-follows impossible.
  const { error: dupErr } = await A.keyed
    .from("follows")
    .insert({ follower_id: A.user.id, seller_id: B.user.id });
  check("duplicate follow is rejected", !!dupErr, dupErr?.message);

  // 3. Following yourself is blocked twice over (RLS with_check +
  //    the table's check constraint).
  const { error: selfErr } = await A.keyed
    .from("follows")
    .insert({ follower_id: A.user.id, seller_id: A.user.id });
  check("self-follow is rejected", !!selfErr, selfErr?.message);

  // 4. Anonymous visitors have no uid — an anon client trying to
  //    forge someone else's follow is stopped by RLS.
  const anon = createClient(url, key);
  const { error: anonErr } = await anon
    .from("follows")
    .insert({ follower_id: A.user.id, seller_id: B.user.id });
  check("anon cannot follow", !!anonErr, anonErr?.message);

  // 5. The SELLER cannot delete someone else's follow — RLS delete
  //    is limited to your own rows (deletes filter, they don't error).
  await B.keyed
    .from("follows")
    .delete()
    .eq("follower_id", A.user.id)
    .eq("seller_id", B.user.id);
  check(
    "the seller cannot remove a follower",
    (await followerCount(B.user.id)) === 1,
  );

  // 6. A can see the sellers they follow (this is the /following page).
  const { data: mine } = await A.keyed
    .from("follows")
    .select("seller_id")
    .eq("follower_id", A.user.id);
  check(
    "you can list the sellers you follow",
    mine?.length === 1 && mine[0].seller_id === B.user.id,
    JSON.stringify(mine),
  );

  // 7. A can unfollow (the Follow button's toggle-off).
  const { error: unfollowErr } = await A.keyed
    .from("follows")
    .delete()
    .eq("seller_id", B.user.id)
    .eq("follower_id", A.user.id);
  check(
    "you can unfollow",
    !unfollowErr && (await followerCount(B.user.id)) === 0,
    unfollowErr?.message,
  );

  // 8. Follows die with the account (the FK cascade) — re-follow,
  //    delete the follower, count returns to zero.
  await A.keyed
    .from("follows")
    .insert({ follower_id: A.user.id, seller_id: B.user.id });
  check(
    "re-follow works after unfollowing",
    (await followerCount(B.user.id)) === 1,
  );
  try {
    await svc.auth.admin.deleteUser(A.user.id);
  } catch {
    // handled by the count below
  }
  check(
    "deleting a follower removes their follows",
    (await followerCount(B.user.id)) === 0,
  );

  await B.keyed.auth.signOut();
  await anon.auth.signOut();
  try {
    await svc.auth.admin.deleteUser(B.user.id);
  } catch {
    // best effort
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
