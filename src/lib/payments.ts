// Client-side helpers for the shared payment core (migration 0015, B2).
//
// startCheckout() is the ONE entry point every paid action goes through:
// it POSTs to /api/paystack/initialize with the caller's session token,
// the server re-prices the order from premium_settings / categories
// (never from this payload), then either
//   - grants straight away when the price is ₦0 (the launch state), or
//   - redirects the browser to the local /pay/<reference> hub (27 Dec),
//     which offers bank transfer — details from premium_settings — and,
//     when PAYSTACK_SECRET_KEY exists, Paystack's hosted checkout.
// Paystack sends the buyer back to /api/paystack/callback, which verifies
// server-to-server and settles the order — no webhook needed; a bank
// transfer is settled by the admin on /admin/payments instead.
import { supabase } from "@/lib/supabase";

export type CheckoutPurpose =
  | "post_fee"
  | "featured_ad"
  | "pro_seller"
  | "ad_allowance"
  | "top_ad"
  | "banner_ad";

export type CheckoutResult =
  | { status: "granted"; reference?: string }
  | { status: "checkout"; url: string }
  | { status: "unavailable"; error: string }
  | { status: "error"; error: string };

/**
 * Start a checkout (or collect a free grant). Navigates away to the
 * payment hub when payment is due, so only update UI for
 * "granted" / "error".
 */
export async function startCheckout(input: {
  purpose: CheckoutPurpose;
  listingId?: string;
  category?: string;
  returnTo?: string;
  /**
   * Boost length (0018): 7/14/30 for featured_ad, 30/365 for pro_seller.
   * Omitted = the standard tier (30-day featured, monthly Pro). The server
   * re-prices from premium_settings either way — this never sets a price.
   */
  days?: number;
}): Promise<CheckoutResult> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return { status: "error", error: "Sign in first" };

  let res: Response;
  try {
    res = await fetch("/api/paystack/initialize", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify(input),
    });
  } catch {
    return { status: "error", error: "Network error — try again" };
  }

  const body = (await res.json().catch(() => null)) as
    | (Record<string, unknown> & { status?: string; error?: string; url?: string })
    | null;

  if (!res.ok || !body?.status || body.status === "error") {
    return { status: "error", error: body?.error ?? "Checkout failed" };
  }
  if (body.status === "unavailable") {
    return { status: "unavailable", error: body.error ?? "Payments not configured" };
  }
  if (body.status === "checkout" && typeof body.url === "string") {
    window.location.assign(body.url); // full navigation — /pay hub or Paystack
    return { status: "checkout", url: body.url };
  }
  return body as CheckoutResult; // "granted"
}

/** What the post form needs to know before allowing a submission. */
export type PostingState = {
  fee_kobo: number;
  allowance: number;
  used: number;
  credits: number;
  paid_fee_waiting: boolean;
  can_post: boolean;
  requires_payment: boolean;
};

/** null when signed out or the 0015 migration hasn't run yet. */
export async function postingState(
  category?: string,
): Promise<PostingState | null> {
  const { data, error } = await supabase.rpc("my_posting_state", {
    p_category: category || null,
  });
  if (error) return null;
  return data as PostingState;
}

/** Kobo → "₦1,500" (prices are stored as integer kobo everywhere). */
export function koboToNaira(kobo: number): string {
  return `₦${Math.round(kobo / 100).toLocaleString("en-NG")}`;
}

/** "₦1,500" → 150000 kobo (input parsing for the admin pricing card). */
export function nairaToKobo(naira: string): number {
  const n = Number(String(naira).replace(/[^\d.]/g, ""));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}
