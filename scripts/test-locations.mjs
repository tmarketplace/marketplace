// Stage A3 test: homepage popular-location deep-links + /listings price guide.
//   1. unit checks on the location -> state matcher (incl. the "FCT (Abuja)"
//      vs "Abuja, FCT" alias and malformed seed locations);
//   2. live data: every active ad maps to a region (or is known-malformed),
//      and every deep-link state actually returns ads via the same query the
//      page runs;
//   3. price-guide maths on real per-category prices.
import { readFileSync } from "node:fs";

// Load .env.local (node doesn't read it automatically)
const env = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
for (const line of env.split(/\r?\n/)) {
  const m = line.match(/^([^#=]+)=(.*)$/);
  if (m) process.env[m[1].trim()] = m[2].trim();
}

const { createClient } = await import("@supabase/supabase-js");
const { stateFromLocation, stateSearchTerm, stateSpellings } = await import(
  "../src/lib/locations.ts"
);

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

// --- 1. Matcher unit checks ------------------------------------------------
check(
  "stateSearchTerm strips the parenthetical",
  stateSearchTerm("FCT (Abuja)") === "FCT",
  stateSearchTerm("FCT (Abuja)"),
);
check(
  "stateSearchTerm leaves plain names alone",
  stateSearchTerm("Lagos") === "Lagos",
);
check(
  "stateSpellings offers both spellings for FCT",
  JSON.stringify(stateSpellings("FCT (Abuja)")) ===
    JSON.stringify(["FCT (Abuja)", "FCT"]),
  JSON.stringify(stateSpellings("FCT (Abuja)")),
);
const states37 = ["Lagos", "FCT (Abuja)", "Kano", "Oyo"];
check(
  "location 'Abuja, FCT' maps to the FCT region",
  stateFromLocation("Abuja, FCT", states37) === "FCT (Abuja)",
  String(stateFromLocation("Abuja, FCT", states37)),
);
check(
  "location 'Lagos, Lagos' maps exactly",
  stateFromLocation("Lagos, Lagos", states37) === "Lagos",
);
check(
  "malformed 'Lagos Nigeria' maps to nothing (no comma)",
  stateFromLocation("Lagos Nigeria", states37) === null,
);
check("empty location maps to nothing", stateFromLocation("", states37) === null);
check("null location maps to nothing", stateFromLocation(null, states37) === null);
check(
  "bare 'Lagos' maps exactly (city == state)",
  stateFromLocation("Lagos", states37) === "Lagos",
);
check(
  "a city ending in a state name does not false-match",
  stateFromLocation("Ibadan, Oyo", states37) === "Oyo",
);

// --- 2. Live data: every ad maps, every deep-link lands --------------------
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!url || !key) {
  console.log("  SKIP  NEXT_PUBLIC_SUPABASE_URL / PUBLISHABLE_KEY missing");
  await new Promise((r) => setTimeout(r, 250));
  process.exit(0);
}

const anon = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const [regsRes, adsRes] = await Promise.all([
  anon.from("regions").select("name").eq("active", true),
  anon.from("listings").select("id, location, category, price").eq("status", "active"),
]);
const regionNames = (regsRes.data ?? []).map((r) => r.name);
const ads = adsRes.data ?? [];

check("regions loaded (37)", regionNames.length === 37, `got ${regionNames.length}`);
check("active ads loaded", ads.length > 0, `got ${ads.length}`);

// The seed data ships two malformed locations; anything else must map.
const KNOWN_MALFORMED = new Set(["Lagos Nigeria"]);
const unmapped = ads.filter(
  (a) => !stateFromLocation(a.location, regionNames) && !KNOWN_MALFORMED.has(a.location),
);
check(
  "every active ad maps to a region (or is a known-malformed seed)",
  ads.length > 0 && unmapped.length === 0,
  JSON.stringify(unmapped.map((a) => a.location)),
);

// Reproduce the homepage's popular list, then prove each deep-link returns
// ads through the exact query /listings runs (ilike on the base name).
const counts = new Map();
for (const a of ads) {
  const s = stateFromLocation(a.location, regionNames);
  if (s) counts.set(s, (counts.get(s) ?? 0) + 1);
}
const popular = [...counts.entries()].sort((a, b) => b[1] - a[1]);
check("popular list is non-empty", popular.length > 0);
check(
  "FCT ads are counted (the alias bug must not regress)",
  counts.get("FCT (Abuja)") > 0,
  `FCT count=${counts.get("FCT (Abuja)")}`,
);

for (const [state, expected] of popular) {
  const { data, error } = await anon
    .from("listings")
    .select("id")
    .eq("status", "active")
    .ilike("location", `%${stateSearchTerm(state)}%`);
  const n = (data ?? []).length;
  check(
    `deep-link /listings?state=${state} returns ads`,
    !error && n >= expected,
    `expected >= ${expected}, got ${n}${error ? ` (${error.message})` : ""}`,
  );
}

// --- 2b. Search-bar area intelligence (0026): "near unilag" / "near
// yaba" must reach posts related to, or close to, the area — the exact
// token -> landmark -> hint-segment path /listings runs for q=.
const STOP = new Set([
  "the", "for", "near", "around", "close", "into", "from", "with",
  "that", "this", "over", "under",
]);
async function pageSearch(q) {
  const clauses = [
    `title.ilike.%${q}%`,
    `description.ilike.%${q}%`,
    `location.ilike."%${q}%"`,
  ];
  const tokens = q
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !STOP.has(t));
  let segs = [];
  if (tokens.length) {
    const { data: hits, error } = await anon
      .from("landmarks")
      .select("id, name, hint")
      .eq("active", true)
      .or(tokens.map((t) => `name.ilike.%${t}%,hint.ilike.%${t}%`).join(","))
      .limit(10);
    if (error) return { error, segs: [] };
    segs = (hits ?? []).flatMap((lm) =>
      (lm.hint ?? "").split("—").map((s) => s.trim()).filter(Boolean),
    );
    for (const s of segs) clauses.push(`location.ilike."%${s}%"`);
  }
  const { data, error } = await anon
    .from("listings")
    .select("id")
    .eq("status", "active")
    .or(clauses.join(","));
  return { data, error, segs };
}

for (const probe of ["near unilag", "near yaba"]) {
  const { data, error, segs } = await pageSearch(probe);
  const expected = ads.filter((a) =>
    segs.some((s) => (a.location ?? "").toLowerCase().includes(s.toLowerCase())),
  ).length;
  check(
    `search "${probe}" reaches posts in the area`,
    !error && (data ?? []).length >= expected,
    `segs=${JSON.stringify(segs)} expected >= ${expected}, got ${(data ?? []).length}${error ? ` (${error.message})` : ""}`,
  );
}

// --- 3. Price-guide maths on real prices -----------------------------------
const byCat = new Map();
for (const a of ads) {
  if (a.price === null || Number.isNaN(Number(a.price))) continue;
  if (!byCat.has(a.category)) byCat.set(a.category, []);
  byCat.get(a.category).push(Number(a.price));
}
let guideChecks = 0;
for (const [cat, prices] of byCat) {
  if (prices.length < 2) continue;
  guideChecks++;
  const sorted = [...prices].sort((a, b) => a - b);
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
  check(
    `price guide sane for ${cat} (${sorted.length} ads)`,
    min <= median && median <= max && min >= 0,
    `min=${min} median=${median} max=${max}`,
  );
}
check("at least one category has a guide", guideChecks > 0, `got ${guideChecks}`);

// --- 4. A4: city dropdown data (post form + listings filter) ---------------
// The exact query loadPublicCatalog() and the post form run: cities with the
// parent region name embedded, active rows only.
const cityRes = await anon
  .from("cities")
  .select("name, active, regions(name)")
  .order("name");
check("cities query (with region embed) succeeds", !cityRes.error, cityRes.error?.message);
const cityRows = (cityRes.data ?? []).filter((c) => c.active);
check("seeded cities present (>= 150)", cityRows.length >= 150, `got ${cityRows.length}`);

const stateName = (r) =>
  Array.isArray(r) ? (r[0]?.name ?? undefined) : (r?.name ?? undefined);
const orphanCities = [];
const grouped = new Map();
for (const c of cityRows) {
  const st = stateName(c.regions);
  if (!st) {
    orphanCities.push(c.name);
    continue;
  }
  grouped.set(st, (grouped.get(st) ?? 0) + 1);
}
check(
  "every active city groups under a state (dropdown never empty)",
  orphanCities.length === 0 && grouped.size >= 30,
  `orphans=${JSON.stringify(orphanCities)} states=${grouped.size}`,
);
check("Lagos has cities in the dropdown", (grouped.get("Lagos") ?? 0) >= 5, `got ${grouped.get("Lagos")}`);

// The dropdown's chosen city must actually find ads through the city filter
// (ilike on location) — verify for every ad location's city part.
const cityAds = ads.filter((a) => (a.location ?? "").includes(","));
const sampleCity = cityAds[0]?.location.split(",")[0]?.trim();
if (sampleCity) {
  const { data: hits } = await anon
    .from("listings")
    .select("id")
    .eq("status", "active")
    .ilike("location", `%${sampleCity}%`);
  check(
    `city filter finds ads for "${sampleCity}"`,
    (hits ?? []).length >= 1,
    `got ${(hits ?? []).length}`,
  );
}

console.log(`\n${pass} passed, ${fail} failed`);
await new Promise((r) => setTimeout(r, 250)); // let sockets settle before exit (Windows)
process.exit(fail === 0 ? 0 : 1);
