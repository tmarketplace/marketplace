"use client";

// C1 — "Feature this ad": the owner-only boost button (My ads rows and the
// listing page). The price always comes from premium_settings (public read),
// never from the payload; at launch featured_kobo = 0, so the grant happens
// instantly through create_payment_order with no Paystack involved. Non-
// owners render nothing — visibility is decided by the database anyway.
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { koboToNaira, startCheckout } from "@/lib/payments";
import { supabase } from "@/lib/supabase";

export default function FeatureButton({
  listingId,
  ownerId,
  featuredUntil,
  className,
  onGranted,
}: {
  listingId: string;
  ownerId: string;
  featuredUntil?: string | null;
  className?: string;
  onGranted?: () => void;
}) {
  const { user } = useAuth();
  const router = useRouter();
  const [priceKobo, setPriceKobo] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isOwner = !!user && user.id === ownerId;
  const featured = !!featuredUntil && new Date(featuredUntil) > new Date();

  // Public price row (0015) — read once, only when the owner can act on it.
  useEffect(() => {
    if (!isOwner || featured) return;
    let cancelled = false;
    supabase
      .from("premium_settings")
      .select("featured_kobo")
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelled && data) setPriceKobo(Number(data.featured_kobo));
      });
    return () => {
      cancelled = true;
    };
  }, [isOwner, featured]);

  if (!isOwner) return null;

  if (featuredUntil && new Date(featuredUntil) > new Date()) {
    return (
      <span className="inline-block rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-700">
        ⭐ Featured until{" "}
        {new Date(featuredUntil).toLocaleDateString("en-GB", {
          day: "numeric",
          month: "short",
        })}
      </span>
    );
  }

  async function feature() {
    setBusy(true);
    setError(null);
    const result = await startCheckout({
      purpose: "featured_ad",
      listingId,
      returnTo: window.location.pathname,
    });
    setBusy(false);
    if (result.status === "granted") {
      onGranted?.();
      router.refresh(); // server pages re-read featured_until
    } else if (result.status !== "checkout") {
      // "checkout" means the browser is already navigating to Paystack.
      setError(result.error);
    }
  }

  const label =
    priceKobo === null
      ? "⭐ Feature this ad"
      : priceKobo > 0
        ? `⭐ Feature this ad — ${koboToNaira(priceKobo)}`
        : "⭐ Feature this ad — Free";

  return (
    <span className="flex flex-col gap-1">
      <button
        type="button"
        disabled={busy}
        onClick={() => void feature()}
        className={
          className ??
          "rounded-full border border-amber-200 bg-white px-3.5 py-2 text-xs font-semibold text-amber-700 transition hover:border-amber-400 hover:bg-amber-50 disabled:opacity-50"
        }
      >
        {busy ? "Working…" : label}
      </button>
      {error && <span className="text-[11px] text-red-600">{error}</span>}
    </span>
  );
}
