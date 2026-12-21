// Upgrades the 14 seed ads to the new format:
//   image_path (single) → image_paths (array), condition, "City, State" location.
// Run AFTER migration 0004 has been applied: node scripts/update-seed.mjs
import { readFileSync } from "node:fs";

const env = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
for (const line of env.split(/\r?\n/)) {
  const m = line.match(/^([^#=]+)=(.*)$/);
  if (m) process.env[m[1].trim()] = m[2].trim();
}

const { createClient } = await import("@supabase/supabase-js");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

const EMAIL = "tonlists.seed@mailinator.com";
const PASSWORD = "TonlistsSeed2026!";

const { data, error: authError } = await createClient(url, key).auth.signInWithPassword({
  email: EMAIL,
  password: PASSWORD,
});
if (authError) {
  console.error("Sign-in failed:", authError.message);
  process.exit(1);
}

const supabase = createClient(url, key, {
  global: { headers: { Authorization: `Bearer ${data.session.access_token}` } },
});

// City + State, Craigslist style
const LOCATION_UPDATES = {
  Lagos: "Lagos, Lagos",
  Abuja: "Abuja, FCT",
  Ibadan: "Ibadan, Oyo",
  "Port Harcourt": "Port Harcourt, Rivers",
  Kano: "Kano, Kano",
};

// New/Used — services, jobs & real estate stay null (not applicable)
const CONDITION_UPDATES = {
  "iPhone 13 Pro Max 256GB": "used",
  "Samsung Galaxy A54 5G": "used",
  "Honda Accord 2015": "used",
  "Toyota Camry 2012 (Little Mona)": "used",
  "3-Seater Leather Sofa": "used",
  "Wooden Dining Table (6 seats)": "used",
  "PlayStation 5 Slim + 2 Controllers": "used",
  'LG 55" 4K Smart TV': "used",
  "Men's Designer Sneakers (size 43)": "used",
  "Ankara Fabric Bundle (5 yards)": "new",
};

// Real Estate property fields (migration 0005)
const REAL_ESTATE_UPDATES = {
  "2-Bedroom Flat for Rent": {
    property_type: "Apartment",
    purpose: "rent",
    bedrooms: 2,
  },
};

// Coloured SVG tile (same style as seed.mjs)
function tile(emoji, tint) {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="450">` +
    `<rect width="600" height="450" fill="${tint}"/>` +
    `<text x="300" y="245" font-size="170" text-anchor="middle" ` +
    `dominant-baseline="central">${emoji}</text></svg>`;
  return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
}

// Two showcase property ads (added only if missing)
const NEW_REAL_ESTATE_ADS = [
  {
    title: "450sqm Corner-Piece Land for Sale",
    description:
      "Dry land, no flooding, survey plan available. 5 mins from the Lekki-Epe expressway. Perfect for building or investment. Serious buyers only.",
    category: "Real Estate",
    price: 18500000,
    location: "Ibeju-Lekki, Lagos",
    property_type: "Land",
    purpose: "sale",
    bedrooms: null,
    image_path: tile("🌍", "#f0fdf4"),
  },
  {
    title: "4-Bedroom Duplex for Rent — Banana Island",
    description:
      "Serviced 4-bedroom duplex, all rooms en-suite, Boys quarters, 24/7 power and security. Rent is per year. Inspection any day.",
    category: "Real Estate",
    price: 6500000,
    location: "Ikoyi, Lagos",
    property_type: "Duplex",
    purpose: "rent",
    bedrooms: 4,
    image_path: tile("🏡", "#eff6ff"),
  },
];

const { data: listings, error } = await supabase
  .from("listings")
  .select("id, title, location, image_path, image_paths, condition, property_type, purpose, bedrooms")
  .eq("user_id", data.user.id);

if (error) {
  console.error(
    "Select failed — has migration 0005 been run?",
    error.message,
  );
  process.exit(1);
}

let updated = 0;
for (const l of listings ?? []) {
  const patch = {};
  if (!l.image_paths && l.image_path) patch.image_paths = [l.image_path];
  if (l.condition === undefined || l.condition === null) {
    if (CONDITION_UPDATES[l.title]) patch.condition = CONDITION_UPDATES[l.title];
  }
  if (l.location && LOCATION_UPDATES[l.location]) {
    patch.location = LOCATION_UPDATES[l.location];
  }
  if (REAL_ESTATE_UPDATES[l.title]) {
    Object.assign(patch, REAL_ESTATE_UPDATES[l.title]);
  }

  if (Object.keys(patch).length === 0) continue;

  const { error: updError } = await supabase
    .from("listings")
    .update(patch)
    .eq("id", l.id);
  if (updError) {
    console.error(`Update failed for "${l.title}":`, updError.message);
    process.exit(1);
  }
  updated++;
}

console.log(`Upgraded ${updated} existing seed ads ✅`);

// Add the showcase property ads if they don't exist yet
const existingTitles = new Set((listings ?? []).map((l) => l.title));
const toInsert = NEW_REAL_ESTATE_ADS.filter((a) => !existingTitles.has(a.title)).map(
  (a) => ({ ...a, user_id: data.user.id, status: "active", image_paths: [a.image_path] }),
);

if (toInsert.length > 0) {
  const { error: insertError } = await supabase.from("listings").insert(toInsert);
  if (insertError) {
    console.error("Insert failed — has migration 0005 been run?", insertError.message);
    process.exit(1);
  }
  console.log(`Added ${toInsert.length} showcase property ads 🏠`);
} else {
  console.log("Showcase property ads already exist.");
}
