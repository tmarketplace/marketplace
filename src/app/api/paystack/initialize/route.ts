// POST /api/paystack/initialize — starts a checkout for one of the four
// paid intents (posting fee, featured ad, Pro seller, ad-allowance pack).
//
// The browser sends its Supabase session token; the order itself is priced
// server-side by create_payment_order() from premium_settings / categories
// (0015) — nothing in the request body can set a price. At launch every
// price is ₦0, so orders grant immediately and this route never needs
// PAYSTACK_SECRET_KEY.

import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const PAYSTACK_SECRET_KEY = process.env.PAYSTACK_SECRET_KEY;

const PURPOSES = [
  "post_fee",
  "featured_ad",
  "pro_seller",
  "ad_allowance",
] as const;

type InitBody = {
  purpose?: string;
  listingId?: string | null;
  category?: string | null;
  returnTo?: string | null;
};

type OrderRow = {
  status?: string;
  reference?: string;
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

export async function POST(request: Request): Promise<Response> {
  try {
    if (!SUPABASE_URL || !PUBLISHABLE_KEY) {
      return json(500, { status: "error", error: "server not configured" });
    }

    const body = (await request.json().catch(() => null)) as InitBody | null;
    const purpose = body?.purpose;
    if (!purpose || !(PURPOSES as readonly string[]).includes(purpose)) {
      return json(400, { status: "error", error: "unknown purpose" });
    }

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

    // Price + create the order AS THE CALLER — create_payment_order reads
    // auth.uid() from this token and applies staff / allowance / price
    // rules itself.
    const asUser = createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = (await asUser.rpc("create_payment_order", {
      p_purpose: purpose,
      p_listing_id: body?.listingId ?? null,
      p_category: body?.category ?? null,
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

    // A real price is due → hand off to Paystack.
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
        amount: data.amount_kobo,
        email,
        currency: data.currency ?? "NGN",
        reference: data.reference,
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
      reference: data.reference,
    });
  } catch (err) {
    console.error("paystack initialize:", err);
    return json(500, { status: "error", error: "server error" });
  }
}
