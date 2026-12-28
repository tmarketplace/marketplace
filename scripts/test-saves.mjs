// Saved ads (0023): the buyer's private wishlist — who can save,
// see and unsave.
//
// Probes for the saves table first — SKIPs cleanly until
// RUN-THIS-IN-SUPABASE-16.sql has run (same pattern as the other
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

const savedCount = async (userId) => {
  const { count, error } = await svc
    .from("saves")
    .select("user_id", { count: "exact", head: true })
    .eq("user_id", userId);
  if (error) return -1;
  return count ?? 0;
};

// Probe: does the saves table exist yet? (RUN-16 not run yet).
// Plain select, NOT head:true — a HEAD request hides the 404 body.
const probe = await svc.from("saves").select("user_id").limit(1);
if (probe.error && /does not exist|could not find/i.test(probe.error.message)) {
  console.log("  SKIP  0023 saves (run RUN-THIS-IN-SUPABASE-16.sql)");
} else if (probe.error) {
  check("saves readable", false, probe.error.message);
} else {
  // Two throwaway accounts: the saver and the listing's owner.
  const signup = async (tag) => {
    const c = createClient(url, key);
    const { data } = await c.auth.signUp({
      email: `save-${tag}-${stamp}@mailinator.com`,
      password: "TestPass123!",
    });
    const keyed = createClient(url, key, {
      global: { headers: { Authorization: `Bearer ${data.session.access_token}` } },
    });
    return { keyed, user: data.user };
  };
  const saver = await signup("saver");
  const owner = await signup("owner");
  check("two test users signed up", !!saver.user && !!owner.user);

  // The ad being saved (status is irrelevant to saves — it's an FK).
  const { data: listing } = await owner.keyed
    .from("listings")
    .insert({
      user_id: owner.user.id,
      title: "TEST ONLY - save target",
      description: "temp",
      category: "Other",
      price: 1000,
      status: "active",
    })
    .select("id")
    .single();
  check("test listing created", !!listing);

  // 1. The saver saves the ad — exactly what ♡ Save this ad does.
  const { error: saveErr } = await saver.keyed
    .from("saves")
    .insert({ user_id: saver.user.id, listing_id: listing.id });
  check("a user can save an ad", !saveErr, saveErr?.message);
  check(
    "their own saves come back",
    (await savedCount(saver.user.id)) === 1,
  );

  // 2. Private by design: nobody else's select returns your saves.
  const { data: peek } = await owner.keyed
    .from("saves")
    .select("listing_id")
    .eq("user_id", saver.user.id);
  check("saves are private (stranger sees none)", (peek?.length ?? 0) === 0);

  // 3. The primary key makes double-saves a no-op.
  const { error: dupErr } = await saver.keyed
    .from("saves")
    .insert({ user_id: saver.user.id, listing_id: listing.id });
  check("duplicate save is rejected", !!dupErr, dupErr?.message);

  // 4. Anonymous visitors have no uid — a forged save is stopped by RLS.
  const anon = createClient(url, key);
  const { error: anonErr } = await anon
    .from("saves")
    .insert({ user_id: saver.user.id, listing_id: listing.id });
  check("anon cannot save", !!anonErr, anonErr?.message);

  // 5. The listing's owner cannot delete someone else's save — RLS
  //    delete is limited to your own rows (deletes filter, not error).
  await owner.keyed
    .from("saves")
    .delete()
    .eq("user_id", saver.user.id)
    .eq("listing_id", listing.id);
  check(
    "a stranger cannot unsave your ad",
    (await savedCount(saver.user.id)) === 1,
  );

  // 6. The saver can unsave (the toggle-off on the ad page).
  const { error: unsaveErr } = await saver.keyed
    .from("saves")
    .delete()
    .eq("listing_id", listing.id)
    .eq("user_id", saver.user.id);
  check(
    "you can unsave",
    !unsaveErr && (await savedCount(saver.user.id)) === 0,
    unsaveErr?.message,
  );

  // 7. Saves die with the ad (FK cascade) — save again, delete the
  //    listing, the save goes with it.
  await saver.keyed
    .from("saves")
    .insert({ user_id: saver.user.id, listing_id: listing.id });
  check(
    "re-save works after unsaving",
    (await savedCount(saver.user.id)) === 1,
  );
  await svc.from("listings").delete().eq("id", listing.id);
  check(
    "deleting the ad removes its saves",
    (await savedCount(saver.user.id)) === 0,
  );

  // Cleanup: the throwaway accounts (saves/profiles cascade with them).
  await saver.keyed.auth.signOut();
  await owner.keyed.auth.signOut();
  await anon.auth.signOut();
  for (const u of [saver.user, owner.user]) {
    try {
      await svc.auth.admin.deleteUser(u.id);
    } catch {
      // best effort — every row they owned is already gone
    }
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
