// Quick connection test: verifies the site can reach the Supabase database.
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

const supabase = createClient(url, key);

const { data, error } = await supabase.auth.getSession();

if (error) {
  console.error("CONNECTION FAILED:", error.message);
  process.exit(1);
}

console.log("CONNECTION OK — Supabase reachable, no session yet (expected for a new project).");
