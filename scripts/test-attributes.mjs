// Beat Jiji Wave 2: the specs system (RUN-22) + the seller contact
// phone (RUN-21).
//
//   RUN-22: category_attributes (admin-managed fields per category)
//           + listing_attribute_values (what each ad says) — who may
//           read/write them, the admin_save/delete_attribute RPCs,
//           constraints, cascade.
//   RUN-21: profiles.phone — public read (the "Show contact" reveal),
//           owner-only write, strangers and anon touch nothing.
//
// Probes both first — SKIPs cleanly until RUN-THIS-IN-SUPABASE-21.sql
// and RUN-THIS-IN-SUPABASE-22.sql have run (same pattern as the other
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

const anon = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const svc = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const signup = async (tag) => {
  const c = createClient(url, key);
  const { data } = await c.auth.signUp({
    email: `attr-${tag}-${stamp}@mailinator.com`,
    password: "TestPass123!",
  });
  const keyed = createClient(url, key, {
    global: { headers: { Authorization: `Bearer ${data.session.access_token}` } },
  });
  return { keyed, user: data.user };
};

// Probes: plain selects, NOT head:true — a HEAD request hides the 404.
const probeAttr = await svc.from("category_attributes").select("id").limit(1);
const attrMissing =
  !!probeAttr.error && /does not exist|could not find/i.test(probeAttr.error.message);
if (attrMissing) {
  console.log("  SKIP  0029 specs (run RUN-THIS-IN-SUPABASE-22.sql)");
} else if (probeAttr.error) {
  check("attributes readable", false, probeAttr.error.message);
}

const probePhone = await svc.from("profiles").select("phone").limit(1);
const phoneMissing =
  !!probePhone.error && /does not exist|could not find/i.test(probePhone.error.message);
if (phoneMissing) {
  console.log("  SKIP  0028 phone (run RUN-THIS-IN-SUPABASE-21.sql)");
} else if (probePhone.error) {
  check("profiles.phone readable", false, probePhone.error.message);
}

if (!attrMissing || !phoneMissing) {
  // Three throwaway accounts: admin A, ordinary user T, ad owner O.
  const a = await signup("admin");
  const t = await signup("other");
  const o = await signup("owner");
  const users = [a, t, o];
  const ids = users.map((u) => u.user.id).filter(Boolean);
  check("three test users signed up", ids.length === 3, JSON.stringify(ids));

  const CATEGORY = "Other";
  const FIELD = `TEST ONLY - Battery ${stamp}`; // unique per run
  let fieldId = null;
  let listingId = null;

  if (!attrMissing) {
    // --- 1. Bootstrap A as owner (trusted service-role path) ----------
    const { error: bootErr } = await svc
      .from("admin_staff")
      .insert({ user_id: a.user.id, role: "owner", status: "active" });
    check("A bootstrapped as owner", !bootErr, bootErr?.message);

    // --- 2. Who may create fields? ------------------------------------
    const { error: anonErr } = await anon.from("category_attributes").insert({
      category: CATEGORY,
      name: "TEST ONLY - Anon field",
    });
    check("anon cannot create a field (RLS)", !!anonErr, anonErr?.message);

    const { error: tErr } = await t.keyed.rpc("admin_save_attribute", {
      p_id: null,
      p_category: CATEGORY,
      p_name: "TEST ONLY - Intruder",
      p_kind: "text",
      p_options: [],
      p_required: false,
      p_position: 0,
      p_active: true,
    });
    check(
      "non-admin cannot call admin_save_attribute",
      !!tErr && /Not authorized/i.test(tErr.message),
      tErr?.message,
    );

    // --- 3. The owner creates a field ---------------------------------
    const { data: created, error: createErr } = await a.keyed.rpc(
      "admin_save_attribute",
      {
        p_id: null,
        p_category: CATEGORY,
        p_name: FIELD,
        p_kind: "number",
        p_options: [],
        p_required: false,
        p_position: 3,
        p_active: true,
      },
    );
    check("owner creates a field via the admin RPC", !createErr, createErr?.message);
    fieldId = created?.id ?? null;
    check("create RPC returns the new field id", !!fieldId, JSON.stringify(created));

    const { data: readBack } = await anon
      .from("category_attributes")
      .select("*")
      .eq("name", FIELD)
      .maybeSingle();
    check(
      "anon reads the field back (public)",
      readBack?.category === CATEGORY &&
        readBack?.kind === "number" &&
        readBack?.position === 3 &&
        readBack?.active === true,
      JSON.stringify(readBack),
    );

    // --- 4. List fields keep their options ----------------------------
    const SELECT_FIELD = `TEST ONLY - Size ${stamp}`;
    const { data: selCreated, error: selErr } = await a.keyed.rpc(
      "admin_save_attribute",
      {
        p_id: null,
        p_category: CATEGORY,
        p_name: SELECT_FIELD,
        p_kind: "select",
        p_options: ["Small", "Large"],
        p_required: false,
        p_position: 0,
        p_active: true,
      },
    );
    const { data: selRead } = await anon
      .from("category_attributes")
      .select("options")
      .eq("id", selCreated?.id ?? "")
      .maybeSingle();
    check(
      "select fields keep their options",
      !selErr &&
        Array.isArray(selRead?.options) &&
        selRead.options.join(",") === "Small,Large",
      selErr?.message ?? JSON.stringify(selRead),
    );

    // --- 5. Constraints hold even for the service role ----------------
    const { error: kindErr } = await svc.from("category_attributes").insert({
      category: CATEGORY,
      name: `TEST ONLY - Weird ${stamp}`,
      kind: "weird",
    });
    check("invalid field type rejected", !!kindErr, kindErr?.message);

    const { error: dupErr } = await svc.from("category_attributes").insert({
      category: CATEGORY,
      name: FIELD,
    });
    check(
      "duplicate field in one category rejected",
      !!dupErr && /duplicate|unique|conflict/i.test(dupErr.message),
      dupErr?.message,
    );

    // --- 6. The owner edits a field; the edit is audit-logged ----------
    const { error: editErr } = await a.keyed.rpc("admin_save_attribute", {
      p_id: fieldId,
      p_category: CATEGORY,
      p_name: `${FIELD} v2`,
      p_kind: "number",
      p_options: [],
      p_required: true,
      p_position: 7,
      p_active: true,
    });
    const { data: edited } = await anon
      .from("category_attributes")
      .select("*")
      .eq("id", fieldId ?? "")
      .maybeSingle();
    check(
      "owner edits a field (name/required/position)",
      !editErr &&
        edited?.name === `${FIELD} v2` &&
        edited?.required === true &&
        edited?.position === 7,
      editErr?.message ?? JSON.stringify(edited),
    );

    const { data: audit } = await a.keyed.rpc("admin_audit_log", { p_limit: 200 });
    check(
      "field create + edit are audit-logged",
      Array.isArray(audit) &&
        audit.some((r) => r.action === "attribute.create") &&
        audit.some(
          (r) => r.action === "attribute.update" && r.target_id === fieldId,
        ),
      JSON.stringify((audit ?? []).slice(0, 6).map((r) => r.action)),
    );

    // --- 7. Only the owner may delete a field --------------------------
    const { error: tDelErr } = await t.keyed.rpc("admin_delete_attribute", {
      p_id: fieldId,
    });
    check(
      "non-admin cannot delete a field",
      !!tDelErr && /Not authorized/i.test(tDelErr.message),
      tDelErr?.message,
    );

    // --- 8. Values: owner writes, world reads, strangers touch nothing -
    const { data: listing } = await o.keyed
      .from("listings")
      .insert({
        user_id: o.user.id,
        title: "TEST ONLY - attr target",
        description: "temp",
        category: CATEGORY,
        price: 1000,
        status: "active",
      })
      .select("id")
      .single();
    listingId = listing?.id ?? null;
    check("test listing created", !!listingId, listing?.error);

    const valueRow = {
      listing_id: listingId,
      attribute_id: fieldId,
      value: "5000",
    };
    const { error: anonValErr } = await anon
      .from("listing_attribute_values")
      .insert(valueRow);
    check("anon cannot write ad values (RLS)", !!anonValErr, anonValErr?.message);

    const { error: tValErr } = await t.keyed
      .from("listing_attribute_values")
      .insert(valueRow);
    check(
      "a stranger cannot write your ad's values",
      !!tValErr,
      tValErr?.message,
    );

    const { error: ownValErr } = await o.keyed
      .from("listing_attribute_values")
      .insert(valueRow);
    check("the owner writes values for their own ad", !ownValErr, ownValErr?.message);

    const { data: publicVal } = await anon
      .from("listing_attribute_values")
      .select("value")
      .eq("listing_id", listingId ?? "")
      .maybeSingle();
    check("values are publicly readable", publicVal?.value === "5000", JSON.stringify(publicVal));

    const { error: updValErr } = await o.keyed
      .from("listing_attribute_values")
      .update({ value: "4500" })
      .eq("listing_id", listingId ?? "")
      .eq("attribute_id", fieldId ?? "");
    const { data: afterUpd } = await anon
      .from("listing_attribute_values")
      .select("value")
      .eq("listing_id", listingId ?? "")
      .maybeSingle();
    check(
      "the owner updates a saved value",
      !updValErr && afterUpd?.value === "4500",
      updValErr?.message ?? JSON.stringify(afterUpd),
    );

    await t.keyed
      .from("listing_attribute_values")
      .delete()
      .eq("listing_id", listingId ?? "")
      .eq("attribute_id", fieldId ?? "");
    const { data: afterStrangerDel } = await anon
      .from("listing_attribute_values")
      .select("value")
      .eq("listing_id", listingId ?? "")
      .maybeSingle();
    check(
      "a stranger cannot delete your values",
      afterStrangerDel?.value === "4500",
      JSON.stringify(afterStrangerDel),
    );

    const { error: ownDelErr } = await o.keyed
      .from("listing_attribute_values")
      .delete()
      .eq("listing_id", listingId ?? "")
      .eq("attribute_id", fieldId ?? "");
    const { count: afterOwnDel } = await anon
      .from("listing_attribute_values")
      .select("listing_id", { count: "exact", head: true })
      .eq("listing_id", listingId ?? "");
    check(
      "the owner deletes a value",
      !ownDelErr && afterOwnDel === 0,
      ownDelErr?.message ?? `count=${afterOwnDel}`,
    );

    // --- 9. Deleting a field takes its values with it ------------------
    await o.keyed.from("listing_attribute_values").insert(valueRow);
    const { error: cascadeErr } = await a.keyed.rpc("admin_delete_attribute", {
      p_id: fieldId,
    });
    const { count: valCount } = await anon
      .from("listing_attribute_values")
      .select("attribute_id", { count: "exact", head: true })
      .eq("attribute_id", fieldId ?? "");
    const { count: fieldCount } = await anon
      .from("category_attributes")
      .select("id", { count: "exact", head: true })
      .eq("id", fieldId ?? "");
    check(
      "deleting a field cascades its values",
      !cascadeErr && valCount === 0 && fieldCount === 0,
      cascadeErr?.message ?? `values=${valCount} field=${fieldCount}`,
    );
  }

  if (!phoneMissing) {
    // --- RUN-21: profiles.phone ---------------------------------------
    const PHONE = `0801 ${String(stamp).slice(-7)}`;

    const { error: setErr } = await o.keyed
      .from("profiles")
      .update({ phone: PHONE })
      .eq("id", o.user.id);
    check("the owner sets their own phone", !setErr, setErr?.message);

    const { data: readAnon } = await anon
      .from("profiles")
      .select("phone")
      .eq("id", o.user.id)
      .maybeSingle();
    check(
      "anon can read a profile's phone (the reveal)",
      readAnon?.phone === PHONE,
      JSON.stringify(readAnon),
    );

    await t.keyed
      .from("profiles")
      .update({ phone: "0800 000 0000" })
      .eq("id", o.user.id);
    const { data: afterStranger } = await anon
      .from("profiles")
      .select("phone")
      .eq("id", o.user.id)
      .maybeSingle();
    check(
      "a stranger cannot change your phone",
      afterStranger?.phone === PHONE,
      JSON.stringify(afterStranger),
    );

    await anon
      .from("profiles")
      .update({ phone: "0800 111 2222" })
      .eq("id", o.user.id);
    const { data: afterAnon } = await anon
      .from("profiles")
      .select("phone")
      .eq("id", o.user.id)
      .maybeSingle();
    check(
      "anon cannot change a phone",
      afterAnon?.phone === PHONE,
      JSON.stringify(afterAnon),
    );

    const { error: clearErr } = await o.keyed
      .from("profiles")
      .update({ phone: null })
      .eq("id", o.user.id);
    const { data: afterClear } = await anon
      .from("profiles")
      .select("phone")
      .eq("id", o.user.id)
      .maybeSingle();
    check(
      "clearing your phone works (back to chat-only)",
      !clearErr && (afterClear?.phone ?? null) === null,
      clearErr?.message ?? JSON.stringify(afterClear),
    );
  }

  // --- RUN-32: Fashion's Jiji spec fields (skip-guarded) ---------------
  // Pure seed — 0 rows means Tony hasn't run RUN-THIS-IN-SUPABASE-32.sql
  // yet, so the checks sit out (same pattern as the RUN-gated probes).
  const fashion = await anon
    .from("category_attributes")
    .select("name, kind, options, required, position")
    .eq("category", "Fashion")
    .order("position");
  if (fashion.error) {
    check("Fashion spec fields readable", false, fashion.error.message);
  } else if ((fashion.data ?? []).length === 0) {
    console.log("  SKIP  RUN-32 not applied yet — Fashion spec checks skipped");
  } else {
    const byName = Object.fromEntries(
      (fashion.data ?? []).map((r) => [r.name, r]),
    );
    const expected = [
      ["Type", "select"],
      ["Type details", "text"],
      ["Gender", "select"],
      ["Brand", "text"],
      ["Color", "select"],
      ["Material", "select"],
      ["Closure", "select"],
      ["Size", "text"],
    ];
    check(
      "RUN-32: Fashion has the 8 Jiji fields, right kinds, in order",
      expected.every(
        ([n, k], i) =>
          byName[n] && byName[n].kind === k && byName[n].position === i + 1,
      ),
      JSON.stringify(
        (fashion.data ?? []).map((r) => `${r.position}:${r.name}:${r.kind}`),
      ),
    );
    check(
      "Type is a rich dropdown, Gender covers adults + kids",
      (byName["Type"]?.options ?? []).length >= 15 &&
        (byName["Type"]?.options ?? []).includes("Other") &&
        (byName["Gender"]?.options ?? []).includes("Unisex") &&
        (byName["Gender"]?.options ?? []).includes("Baby") &&
        (byName["Color"]?.options ?? []).length >= 10,
      JSON.stringify({
        type: (byName["Type"]?.options ?? []).length,
        gender: byName["Gender"]?.options,
      }),
    );
    check(
      "every Fashion spec field is optional",
      expected.every(([n]) => byName[n] && byName[n].required === false),
      JSON.stringify(
        (fashion.data ?? []).map((r) => `${r.name}:${r.required}`),
      ),
    );
  }

  // --- RUN-33: Cars & Vehicles spec fields (skip-guarded) -------------
  // Pure seed — 0 rows, or the two RUN-33 columns not existing yet,
  // means Tony hasn't run RUN-THIS-IN-SUPABASE-33.sql, so the checks
  // sit out (same pattern as RUN-32 above).
  const cars = await anon
    .from("category_attributes")
    .select(
      "name, kind, options, required, position, depends_on, options_map",
    )
    .eq("category", "Cars & Vehicles")
    .order("position");
  const carsSeeded = !cars.error && (cars.data ?? []).length > 0;
  if (carsSeeded) {
    const by = Object.fromEntries((cars.data ?? []).map((r) => [r.name, r]));
    const expected = [
      "Make",
      "Model",
      "Year of Manufacture",
      "Transmission",
      "Color",
      "Interior Color",
      "Registered Car",
    ];
    check(
      "RUN-33: the 7 cars fields, right names, in order, all optional",
      expected.every(
        (n, i) => by[n] && by[n].position === i + 1 && by[n].required === false,
      ),
      JSON.stringify((cars.data ?? []).map((r) => `${r.position}:${r.name}`)),
    );

    const makes = by["Make"]?.options ?? [];
    const map = by["Model"]?.options_map ?? {};
    const badLists = Object.entries(map).filter(
      ([, l]) => !Array.isArray(l) || l.length === 0 || l[l.length - 1] !== "Other",
    );
    check(
      "RUN-33: Model depends on Make, keyed to every make, all lists end Other",
      by["Model"]?.depends_on === "Make" &&
        makes.length >= 100 &&
        Object.keys(map).length === makes.length &&
        makes.every((m) => Array.isArray(map[m]) && map[m].length > 0) &&
        badLists.length === 0,
      JSON.stringify({
        depends: by["Model"]?.depends_on,
        makes: makes.length,
        keys: Object.keys(map).length,
        bad: badLists.map(([k]) => k).slice(0, 5),
      }),
    );

    check(
      "RUN-33: year range, transmission, registered, colour picks",
      (by["Year of Manufacture"]?.options ?? []).length >= 50 &&
        by["Year of Manufacture"]?.options?.[0] === "2027" &&
        JSON.stringify(by["Transmission"]?.options) ===
          JSON.stringify(["Automatic", "Manual", "CVT", "Dual-Clutch (DCT)"]) &&
        JSON.stringify(by["Registered Car"]?.options) ===
          JSON.stringify(["Yes", "No"]) &&
        (by["Color"]?.options ?? []).length >= 14 &&
        (by["Interior Color"]?.options ?? []).length >= 9,
      JSON.stringify({
        years: (by["Year of Manufacture"]?.options ?? []).length,
        first: by["Year of Manufacture"]?.options?.[0],
        colours: (by["Color"]?.options ?? []).length,
        interior: (by["Interior Color"]?.options ?? []).length,
      }),
    );
  } else if (
    cars.error &&
    !/depends_on|options_map|PGRST204/i.test(cars.error.message ?? "")
  ) {
    check("Cars & Vehicles spec fields readable", false, cars.error.message);
  } else {
    console.log("  SKIP  RUN-33 not applied yet — cars spec checks skipped");
  }

  // --- Cleanup: audit rows, TEST ONLY data, throwaway accounts --------
  await svc.from("admin_audit_logs").delete().in("actor_id", ids);
  await svc.from("category_attributes").delete().like("name", "TEST ONLY%");
  if (listingId) await svc.from("listings").delete().eq("id", listingId);
  await svc.from("admin_staff").delete().in("user_id", ids);
  for (const c of users) await c.keyed.auth.signOut();
  await anon.auth.signOut();
  for (const uid of ids) {
    await svc.auth.admin.deleteUser(uid).catch(() => {});
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
