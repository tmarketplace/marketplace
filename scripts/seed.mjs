// Seeds Tonlists with demo ads so the site never looks empty on day one.
// Run: node scripts/seed.mjs
//
// Seed account (log in to manage/delete these ads from "My ads"):
//   email:    tonlists.seed@mailinator.com
//   password: TonlistsSeed2026!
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

const supabase = createClient(url, key);

// --- Sign in (or create) the seed account --------------------------------
let userId = null;
let { data: signIn, error: signInError } = await supabase.auth.signInWithPassword({
  email: EMAIL,
  password: PASSWORD,
});

if (signInError) {
  const { data: signUp, error: signUpError } = await supabase.auth.signUp({
    email: EMAIL,
    password: PASSWORD,
  });
  if (signUpError) {
    console.error("Could not create seed account:", signUpError.message);
    process.exit(1);
  }
  signIn = signUp;
}
userId = signIn.user?.id;
if (!userId) {
  console.error("No session — check email confirmation settings.");
  process.exit(1);
}

const authed = createClient(url, key, {
  global: { headers: { Authorization: `Bearer ${signIn.session.access_token}` } },
});

// --- Idempotency: skip if seed ads already exist -------------------------
const { data: existing } = await authed
  .from("listings")
  .select("id")
  .eq("user_id", userId)
  .limit(1);

if (existing && existing.length > 0) {
  console.log("Seed ads already exist — nothing to do.");
  process.exit(0);
}

// --- Ad content ----------------------------------------------------------
// A coloured SVG tile with an emoji: looks intentional, costs nothing,
// and avoids linking to random photos that don't match the ad.
function tile(emoji, tint) {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="450">` +
    `<rect width="600" height="450" fill="${tint}"/>` +
    `<text x="300" y="245" font-size="170" text-anchor="middle" ` +
    `dominant-baseline="central">${emoji}</text></svg>`;
  return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
}

const ADS = [
  ["iPhone 13 Pro Max 256GB", "Clean condition, no scratches. Comes with original box, cable and a new case. Battery health 91%. Available for inspection in Lekki.", "Mobile Phones", 750000, "Lagos", tile("📱", "#ecfdf5")],
  ["Samsung Galaxy A54 5G", "Barely used, 128GB. Screen protector still on. No dents or scratches. Selling to upgrade.", "Mobile Phones", 320000, "Abuja", tile("📱", "#eff6ff")],
  ["Honda Accord 2015", "Quiet engine, clean interior, automatic transmission. Serviced last month. Documents ready for transfer.", "Cars & Vehicles", 8500000, "Lagos", tile("🚗", "#fef3c7")],
  ["Toyota Camry 2012 (Little Mona)", "2.4L, good condition, AC working fine. One owner. Price slightly negotiable for serious buyers.", "Cars & Vehicles", 4800000, "Ibadan", tile("🚗", "#fee2e2")],
  ["3-Seater Leather Sofa", "Brown leather, very comfortable, no tears. Moving out of the country so it must go this month.", "Furniture", 180000, "Port Harcourt", tile("🛋️", "#f5f3ff")],
  ["Wooden Dining Table (6 seats)", "Solid wood, sturdy, seats six comfortably. A few minor marks but in great shape.", "Furniture", 250000, "Abuja", tile("🪑", "#fff7ed")],
  ["PlayStation 5 Slim + 2 Controllers", "Barely used, plays perfectly. Includes 2 controllers and 3 games. No repairs ever.", "Electronics", 520000, "Lagos", tile("🎮", "#ecfeff")],
  ['LG 55" 4K Smart TV', "Bought last year, works perfectly. Netflix, YouTube and DSTV ready. Wall mount included.", "Electronics", 320000, "Kano", tile("📺", "#f0fdf4")],
  ["Men's Designer Sneakers (size 43)", "Worn twice, wrong size for me. Original, with box. Clean white colourway.", "Fashion", 45000, "Lagos", tile("👟", "#fdf4ff")],
  ["Ankara Fabric Bundle (5 yards)", "Original wax print, beautiful pattern. Enough for a full outfit plus headwrap.", "Fashion", 25000, "Ibadan", tile("👗", "#fffbeb")],
  ["Experienced Bricklayer Needed", "Ongoing construction project in Yaba. Daily pay, tools provided. Must have at least 3 years experience.", "Jobs", 150000, "Lagos", tile("🔨", "#f1f5f9")],
  ["2-Bedroom Flat for Rent", "Neat 2-bedroom flat, pre-paid meter, water running 24/7. Secure compound with parking. One year upfront.", "Real Estate", 1200000, "Abuja", tile("🏠", "#ecfdf5")],
  ["AC Repair & Servicing", "Fast response within Lagos. Split and window units. Free diagnosis when you book same day.", "Services", 15000, "Lagos", tile("❄️", "#e0f2fe")],
  ["Professional Website Design", "Modern, mobile-friendly websites for small businesses. Includes contact form and Google listing setup.", "Services", 750000, "Lagos", tile("💻", "#f1f5f9")],
];

const rows = ADS.map(([title, description, category, price, location, image_path]) => ({
  user_id: userId,
  title,
  description,
  category,
  price,
  location,
  image_path,
  status: "active",
}));

const { data: inserted, error } = await authed.from("listings").insert(rows).select("id");
if (error) {
  console.error("Seed failed:", error.message);
  process.exit(1);
}

console.log(`Seeded ${inserted.length} ads for Tonlists 🎉`);
console.log(`Manage them by signing in as ${EMAIL} / ${PASSWORD} → "My ads"`);
