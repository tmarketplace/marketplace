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

// New/Used — services & jobs stay null (not applicable)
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

const { data: listings, error } = await supabase
  .from("listings")
  .select("id, title, location, image_path, image_paths, condition")
  .eq("user_id", data.user.id);

if (error) {
  console.error(
    "Select failed — has migration 0004 been run?",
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

console.log(
  `Upgraded ${updated} of ${(listings ?? []).length} seed ads to the new format ✅`,
);
