// POST /api/paystack/initialize — starts a checkout for one of the paid
// intents (posting fee, Featured Ad, Top Ad, Pro seller, ad-allowance
// pack, Banner advertising).
//
// The browser sends its Supabase session token; the order itself is priced
// server-side by create_payment_order() from premium_settings / categories
// (0015) — nothing in the request body can set a price. At launch every
// price is ₦0, so orders grant immediately and this route never needs
// PAYSTACK_SECRET_KEY.
//
// Two ways to settle a priced order (manual bank transfer added 27 Dec):
//   - default ("chooser"): the caller is sent to the local /pay/<reference>
//     hub, which shows bank transfer (details from premium_settings) and —
//     when PAYSTACK_SECRET_KEY exists — a "pay with card" button. Works
//     with no Paystack account at all.
//   - method "paystack": hand the order straight to Paystack's hosted
//     checkout (503 unavailable when the key is missing). The hub uses
//     this to resume an EXISTING order via { reference } — a resume never
//     creates a second row, so the reference stays the single truth.

import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const PAYSTACK_SECRET_KEY = process.env.PAYSTACK_SECRET_KEY;

const PURPOSES = [
  "post_fee",
  "featured_ad",
  "pro_seller",
  "ad_allowance",
  "top_ad",
  "banner_ad",
] as const;

const REF_RE = /^[A-Za-z0-9_-]{8,120}$/;

type InitBody = {
  purpose?: string;
  listingId?: string | null;
  category?: string | null;
  returnTo?: string | null;
  /** Boost length for featured_ad (7/14/30) / pro_seller (30/365). */
  days?: number | null;
  /** "chooser" (default) → local /pay hub; "paystack" → hosted checkout. */
  method?: string;
  /** Resume an existing pending order instead of creating one. */
  reference?: string;
};

type OrderRow = {
  status?: string;
  reference?: string;
  purpose?: string;
  amount_kobo?: number;
  currency?: string;
};

function json(status: number, body: Record<string, unknown>): Response {
  return Response.json(body, { status });
}

/** Resolve the caller's auth token against GoTrue (same as /api/notify). */
async function verifyActor(
  token: string,
): Promise<{ id: string; email?: string } | null> {
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: {
        apikey: PUBLISHABLE_KEY!,
        Authorization: `Bearer ${token}`,
      },
    });
    if (!res.ok) return null;
    const user = (await res.json()) as { id?: string; email?: string };
    if (!user.id) return null;
    return { id: user.id, email: user.email };
  } catch {
    return null;
  }
}

/** Hand an existing order to Paystack's hosted checkout (needs the key). */
async function startPaystack(
  order: OrderRow,
  actor: { id: string; email?: string },
  returnTo: string,
  purpose: string,
  request: Request,
): Promise<Response> {
  if (!PAYSTACK_SECRET_KEY) {
    return json(503, {
      status: "unavailable",
      error: "Payments are not configured yet",
    });
  }

  const email = actor.email;
  if (!email) {
    return json(400, { status: "error", error: "account has no email" });
  }

  const origin = new URL(request.url).origin;
  const init = await fetch("https://api.paystack.co/transaction/initialize", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount: order.amount_kobo,
      email,
      currency: order.currency ?? "NGN",
      reference: order.reference,
      callback_url: `${origin}/api/paystack/callback`,
      metadata: { return_to: returnTo, purpose },
    }),
  });
  const payload = (await init.json().catch(() => null)) as {
    message?: string;
    data?: { authorization_url?: string };
  } | null;

  if (!init.ok || !payload?.data?.authorization_url) {
    console.error("paystack initialize:", payload?.message ?? init.status);
    return json(502, {
      status: "error",
      error: payload?.message ?? "Paystack rejected the checkout",
    });
  }

  return json(200, {
    status: "checkout",
    url: payload.data.authorization_url,
    reference: order.reference,
  });
}

export async function POST(request: Request): Promise<Response> {
  try {
    if (!SUPABASE_URL || !PUBLISHABLE_KEY) {
      return json(500, { status: "error", error: "server not configured" });
    }

    const body = (await request.json().catch(() => null)) as InitBody | null;

    const token = (request.headers.get("authorization") ?? "").replace(
      /^Bearer\s+/i,
      "",
    );
    if (!token) return json(401, { status: "error", error: "missing token" });
    const actor = await verifyActor(token);
    if (!actor) return json(401, { status: "error", error: "invalid token" });

    // returnTo must stay on this site (open-redirect guard).
    const returnTo =
      typeof body?.returnTo === "string" &&
      body.returnTo.startsWith("/") &&
      !body.returnTo.startsWith("//")
        ? body.returnTo
        : "/my-ads";

    const asUser = createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // --- Resume path: the /pay hub's "pay with card" button ---------------
    if (typeof body?.reference === "string") {
      if (!REF_RE.test(body.reference)) {
        return json(400, { status: "error", error: "bad reference" });
      }
      // RLS already scopes payments to their owner; the explicit eq() keeps
      // the intent obvious and means a stranger's reference reads as null.
      const { data: existing, error: lookErr } = await asUser
        .from("payments")
        .select("reference, purpose, status, amount_kobo, currency")
        .eq("reference", body.reference)
        .eq("user_id", actor.id)
        .maybeSingle();
      if (lookErr) {
        return json(400, { status: "error", error: lookErr.message });
      }
      if (!existing) {
        return json(404, { status: "error", error: "unknown order" });
      }
      if (existing.status !== "pending") {
        return json(400, {
          status: "error",
          error: `order is ${existing.status ?? "unknown"}`,
        });
      }
      return startPaystack(
        existing,
        actor,
        returnTo,
        existing.purpose ?? "post_fee",
        request,
      );
    }

    // --- Create path: price + create the order AS THE CALLER --------------
    // create_payment_order reads auth.uid() from this token and applies
    // staff / allowance / price rules itself.
    const purpose = body?.purpose;
    if (!purpose || !(PURPOSES as readonly string[]).includes(purpose)) {
      return json(400, { status: "error", error: "unknown purpose" });
    }

    // days is only forwarded when the caller sent a valid one — older
    // databases (pre RUN-11) don't have the 4-arg create_payment_order
    // yet, and the default flows don't need it.
    const days =
      typeof body?.days === "number" &&
      Number.isInteger(body.days) &&
      body.days > 0 &&
      body.days <= 365
        ? body.days
        : null;

    const { data, error } = (await asUser.rpc("create_payment_order", {
      p_purpose: purpose,
      p_listing_id: body?.listingId ?? null,
      p_category: body?.category ?? null,
      ...(days !== null ? { p_days: days } : {}),
    })) as { data: OrderRow | null; error: { message: string } | null };

    if (error || !data?.reference) {
      // The RPC validates (ad is yours, category exists, …) — its messages
      // are safe to show the caller.
      console.error("create_payment_order:", error?.message);
      return json(400, {
        status: "error",
        error: error?.message ?? "could not create order",
      });
    }

    if (data.status === "granted") {
      // ₦0 at launch (or staff, or free slot / pack credit) — done.
      return json(200, {
        status: "granted",
        reference: data.reference,
        purpose,
      });
    }

    // A real price is due → hand off exactly as requested.
    if (body?.method === "paystack") {
      return startPaystack(data, actor, returnTo, purpose, request);
    }

    // Default: the local payment hub — bank transfer always (when account
    // details are configured), card only when the key exists.
    return json(200, {
      status: "checkout",
      url: `/pay/${data.reference}?back=${encodeURIComponent(returnTo)}`,
      reference: data.reference,
      card: Boolean(PAYSTACK_SECRET_KEY),
    });
  } catch (err) {
    console.error("paystack initialize:", err);
    return json(500, { status: "error", error: "server error" });
  }
}
