// Card feeds attach the ad's seller (verified badge + join date) so
// ListingCard can render the Jiji-style trust line — "✓ Verified ·
// 5 yrs on Tonlists" (Tony, 29 Dec). One extra profiles query per
// feed; profiles are publicly readable, and a failed lookup simply
// leaves the line off the card — the feed itself never breaks.
//
// listings.user_id has no FK to profiles (it points at auth.users),
// so PostgREST embeds can't do this — hence the helper.
import { supabase } from "@/lib/supabase";
import type { Listing } from "@/lib/listings";

/** Mutates `rows` in place (adds `seller`) and returns them. */
export async function attachSellers<
  T extends { user_id: string },
>(rows: T[]): Promise<T[]> {
  if (rows.length === 0) return rows;
  const ids = [...new Set(rows.map((r) => r.user_id))];
  // is_official_store (RUN-24) drives the "Tonlists Direct" card badge;
  // if that column isn't there yet, retry without it so the trust line
  // survives either way.
  let data: {
    id: string;
    full_name: string | null;
    verified: boolean | null;
    created_at: string | null;
    is_official_store?: boolean | null;
  }[] | null;
  ({ data } = await supabase
    .from("profiles")
    .select("id, full_name, verified, created_at, is_official_store")
    .in("id", ids));
  if (data == null) {
    ({ data } = await supabase
      .from("profiles")
      .select("id, full_name, verified, created_at")
      .in("id", ids));
  }
  if (data == null) return rows; // lookup miss → cards skip the line
  const byId = new Map<string, Listing["seller"]>(
    data.map((p) => [p.id as string, p as Listing["seller"]]),
  );
  for (const r of rows) {
    (r as T & { seller?: Listing["seller"] }).seller =
      byId.get(r.user_id) ?? null;
  }
  return rows;
}
