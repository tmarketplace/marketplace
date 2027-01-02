import { supabase } from "@/lib/supabase";

/**
 * Is the public pricing page switched on?
 *
 * Reads `premium_settings.pricing_page_public` (RUN-THIS-IN-SUPABASE-34.sql).
 * Safe to call on the server — the /pricing layout gates the route with a
 * real 307 — and in the browser, where `usePricingPublic()` caches it.
 *
 * Hidden is both the column default and the answer when the column doesn't
 * exist yet, so the site behaves identically before and after RUN-34: no
 * link, no CTA, /pricing redirects home. Flipping it on is a pure admin
 * action, never a deploy.
 */
export async function pricingPagePublic(): Promise<boolean> {
  try {
    const { data, error } = await supabase
      .from("premium_settings")
      .select("pricing_page_public")
      .eq("id", 1)
      .maybeSingle();
    if (error) return false; // column not there yet, or RLS said no
    return !!data?.pricing_page_public;
  } catch {
    return false;
  }
}
