// POST /api/track — counts ad views, ad clicks and profile views
// for sellers (0021/0022).
//
// The browser fires this beacon itself: a view when a listing page
// mounts (ViewTracker), a click when "Chat with seller" is pressed
// (ChatButton), a profile view when a seller page mounts. The route
// validates the payload, drops obvious bots, then bumps an atomic
// counter in the database with the service role — the public anon
// key cannot inflate anyone's numbers.
//
// The beacon is best-effort: every failure path answers 200/400/503
// with { ok: false } and never surfaces an error to the reader.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { isAdStatId, isAdStatKind, isBotUserAgent } from "@/lib/ad-stats";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

function json(status: number, body: Record<string, unknown>): Response {
  return Response.json(body, { status });
}

let serviceClient: SupabaseClient | null = null;
function getService(): SupabaseClient | null {
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) return null;
  if (!serviceClient) {
    serviceClient = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return serviceClient;
}

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json(400, { ok: false, reason: "bad_json" });
  }

  const { id, kind } = (body ?? {}) as { id?: unknown; kind?: unknown };
  if (!isAdStatId(id) || !isAdStatKind(kind)) {
    return json(400, { ok: false, reason: "bad_payload" });
  }

  // Crawlers and raw HTTP clients are acknowledged but not counted.
  if (isBotUserAgent(req.headers.get("user-agent"))) {
    return json(200, { ok: true, counted: false });
  }

  const svc = getService();
  if (!svc) return json(503, { ok: false, reason: "not_configured" });

  // Atomic increments (0021/0022). Pre-RUN the functions may not
  // exist yet — a failed count is not an error the reader should
  // ever see.
  const { error } =
    kind === "profile"
      ? await svc.rpc("bump_profile_view", { p_id: id })
      : await svc.rpc("bump_listing_stat", { p_id: id, p_kind: kind });
  if (error) {
    console.error(`track: could not bump ${kind} for ${id}: ${error.message}`);
    return json(200, { ok: false, reason: "bump_failed" });
  }
  return json(200, { ok: true, counted: true });
}
