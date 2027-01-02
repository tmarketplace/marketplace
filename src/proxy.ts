import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

// RUN-34 — keep /pricing out of the public site.
//
// The flag lives in premium_settings.pricing_page_public (default FALSE,
// RUN-THIS-IN-SUPABASE-34.sql). This is the gate that makes GET /pricing
// answer with a real 307 before anything is rendered, so a crawler, curl or
// a pasted link all land on the homepage and never see an empty shell.
//
// Why here and not only in app/pricing/layout.tsx: with Cache Components the
// root layout is a static shell, so a `redirect()` thrown from a nested
// layout can only be delivered *inside* an already-started 200 response
// (x-nextjs-postponed: 1). Proxy runs before the request is rendered at all,
// which is the only place a status code is still free to choose. The layout
// keeps its own check as a safety net for any request that bypasses this.
//
// Deliberately self-contained: the proxy docs say not to rely on shared
// modules or globals here, so this reads the publishable key straight from
// the environment instead of importing src/lib/supabase (which throws when
// env vars are missing) or supabase-js (which would bloat the bundle).
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

async function pricingPagePublic(): Promise<boolean> {
  if (!SUPABASE_URL || !SUPABASE_KEY) return false;
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/premium_settings?select=pricing_page_public&id=eq.1&limit=1`,
      {
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`,
        },
        cache: "no-store",
      },
    );
    if (!res.ok) return false; // column not there yet → hidden, as designed
    const rows: unknown = await res.json();
    const row = Array.isArray(rows) ? rows[0] : null;
    return !!(row as { pricing_page_public?: boolean } | null)
      ?.pricing_page_public;
  } catch {
    return false;
  }
}

export async function proxy(request: NextRequest) {
  if (await pricingPagePublic()) return NextResponse.next();
  return NextResponse.redirect(new URL("/", request.url), 307);
}

// Exact path only: every other route keeps its full static shell.
export const config = {
  matcher: "/pricing",
};
