// GET /api/paystack/callback — where Paystack sends the buyer back.
//
// Verification happens HERE, server-to-server against Paystack's verify
// API (no webhook — preview URLs and local dev are enough). On a verified
// success we settle the order with settle_payment_order (0015: amount
// checked, idempotent, service role) and bounce the buyer back to wherever
// they started with ?payment=success — the UI reacts to that param.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const PAYSTACK_SECRET_KEY = process.env.PAYSTACK_SECRET_KEY;

const REFERENCE_RE = /^[A-Za-z0-9_-]{8,120}$/;

type SettleRow = { status?: string; purpose?: string };

let serviceClient: SupabaseClient | null = null;
function svc(): SupabaseClient {
  if (!serviceClient) {
    serviceClient = createClient(SUPABASE_URL!, SERVICE_ROLE_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return serviceClient;
}

/** Only same-site paths are allowed as return targets (open-redirect guard). */
function safeReturnTo(value: unknown, origin: string): URL {
  if (
    typeof value === "string" &&
    value.startsWith("/") &&
    !value.startsWith("//")
  ) {
    try {
      return new URL(value, origin);
    } catch {
      /* fall through */
    }
  }
  return new URL("/", origin);
}

export async function GET(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url);
    const origin = url.origin;
    // Paystack sends both reference and trxref — accept either.
    const reference =
      url.searchParams.get("reference") ?? url.searchParams.get("trxref");

    const bounce = (to: URL, payment: "success" | "failed", extra?: Record<string, string>) => {
      to.searchParams.set("payment", payment);
      if (extra) for (const [k, v] of Object.entries(extra)) to.searchParams.set(k, v);
      return Response.redirect(to.toString(), 302);
    };

    if (!reference || !REFERENCE_RE.test(reference)) {
      return bounce(new URL("/", origin), "failed", { reason: "bad-reference" });
    }
    if (!SUPABASE_URL || !SERVICE_ROLE_KEY || !PAYSTACK_SECRET_KEY) {
      return bounce(new URL("/", origin), "failed", { reason: "not-configured" });
    }

    // --- verify server-to-server ------------------------------------
    const res = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
      { headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY}` } },
    );
    const payload = (await res.json().catch(() => null)) as {
      message?: string;
      data?: {
        status?: string;
        amount?: number;
        currency?: string;
        metadata?: Record<string, unknown>;
      };
    } | null;
    const data = payload?.data;

    if (!res.ok || !data) {
      console.error("paystack verify:", payload?.message ?? res.status);
      return bounce(new URL("/", origin), "failed", { reason: "verify-failed" });
    }

    const returnTo = safeReturnTo(data.metadata?.return_to, origin);

    if (data.status === "success" && data.currency === "NGN") {
      // settle_payment_order: amount must match the server-priced order,
      // returns the terminal state, never raises (0015).
      const { data: settled, error } = (await svc().rpc("settle_payment_order", {
        p_reference: reference,
        p_amount_kobo: data.amount ?? -1, // -1 can never match → failed
        p_raw: data ?? null,
      })) as { data: SettleRow | null; error: { message: string } | null };

      if (error) console.error("settle_payment_order:", error.message);

      if (settled?.status === "success") {
        return bounce(returnTo, "success", { ref: reference });
      }
      return bounce(returnTo, "failed", { reason: "settle-failed" });
    }

    // Not a verified success (abandoned / failed / wrong currency):
    // record the failure when the order is still open, then bounce back.
    if (data.status === "failed" || data.status === "abandoned") {
      await svc()
        .from("payments")
        .update({ status: "failed" })
        .eq("reference", reference)
        .eq("status", "pending");
    }
    return bounce(returnTo, "failed", { reason: data.status ?? "not-success" });
  } catch (err) {
    console.error("paystack callback:", err);
    return Response.redirect(
      new URL("/?payment=failed&reason=error", new URL(request.url).origin).toString(),
      302,
    );
  }
}
