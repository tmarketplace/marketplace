"use client";

// C1 + 0018 — the owner's boost menu (My ads rows and the listing page).
// One button opens the choice of Featured Ad tiers (7/14/30 days) and the
// Top Ad search boost; every price always comes from premium_settings
// (public read), never from the payload, and a ₦0 price grants instantly
// through create_payment_order with no Paystack involved.
//
// Before RUN-THIS-IN-SUPABASE-11.sql the tier columns don't exist, so the
// first select fails and we fall back to the original single "Feature
// this ad" button (the 30-day tier) — the site keeps working either way.
//
// Non-owners render nothing — visibility is decided by the database
// anyway.
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { usePricingPublic } from "@/lib/pricing";
import { koboToNaira, startCheckout } from "@/lib/payments";
import { supabase } from "@/lib/supabase";

type Tiers = {
  f7: number;
  f14: number;
  f30: number;
  top: number;
  topDays: number;
};

/** Status chip — shown even when the pricing page is switched off. */
function FeaturedChip({ until }: { until: string }) {
  return (
    <span className="inline-block rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-700">
      ⭐ Featured until{" "}
      {new Date(until).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
      })}
    </span>
  );
}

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
  const [tiers, setTiers] = useState<Tiers | null>(null);
  const [legacy, setLegacy] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // While /pricing is off there is nowhere to boost from: the button is
  // hidden, an already-featured ad keeps its "Featured until" chip (RUN-34).
  const pricingPublic = usePricingPublic();

  const isOwner = !!user && user.id === ownerId;
  const featured = !!featuredUntil && new Date(featuredUntil) > new Date();

  // Public price row (0015 + 0018) — read once, only for the owner.
  useEffect(() => {
    if (!isOwner) return;
    let cancelled = false;
    (async () => {
      const full = await supabase
        .from("premium_settings")
        .select(
          "featured_7_kobo, featured_14_kobo, featured_kobo, top_ad_kobo, top_ad_days",
        )
        .maybeSingle();
      if (cancelled) return;
      if (!full.error && full.data) {
        setTiers({
          f7: Number(full.data.featured_7_kobo),
          f14: Number(full.data.featured_14_kobo),
          f30: Number(full.data.featured_kobo),
          top: Number(full.data.top_ad_kobo),
          topDays: Number(full.data.top_ad_days) || 30,
        });
        setLegacy(false);
        return;
      }
      // RUN-11 not run yet: the tier columns don't exist → 30-day only.
      const base = await supabase
        .from("premium_settings")
        .select("featured_kobo")
        .maybeSingle();
      if (cancelled || base.error) {
        setLegacy(true); // last resort: the old button, price unknown
        return;
      }
      setTiers({
        f7: 0,
        f14: 0,
        f30: Number(base.data?.featured_kobo ?? 0),
        top: 0,
        topDays: 30,
      });
      setLegacy(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [isOwner]);

  if (!isOwner) return null;

  // Legacy (pre-RUN-11) keeps the exact old behaviour: a featured ad
  // shows the badge and nothing else.
  if (legacy && featured) return <FeaturedChip until={featuredUntil!} />;

  // Pricing page off: no boost menu anywhere. An ad that is already
  // featured keeps its status chip; everything else shows nothing.
  if (!pricingPublic) {
    return featured ? <FeaturedChip until={featuredUntil!} /> : null;
  }

  async function boost(purpose: "featured_ad" | "top_ad", days?: number) {
    setOpen(false);
    setBusy(true);
    setError(null);
    const result = await startCheckout({
      purpose,
      listingId,
      ...(days !== undefined ? { days } : {}),
      returnTo: window.location.pathname,
    });
    setBusy(false);
    if (result.status === "granted") {
      onGranted?.();
      router.refresh(); // server pages re-read featured_until / top_until
    } else if (result.status !== "checkout") {
      // "checkout" means the browser is already navigating to the hub.
      setError(result.error);
    }
  }

  const price = (kobo: number) => (kobo > 0 ? koboToNaira(kobo) : "Free");
  const loaded = tiers !== null || legacy;

  const legacyLabel =
    tiers === null
      ? "⭐ Feature this ad"
      : tiers.f30 > 0
        ? `⭐ Feature this ad — ${koboToNaira(tiers.f30)}`
        : "⭐ Feature this ad — Free";

  const triggerLabel = legacy
    ? legacyLabel
    : busy
      ? "Working…"
      : featured
        ? "＋ Boost"
        : "⭐ Boost this ad";

  const triggerCls =
    className ??
    (featured
      ? "rounded-full border border-amber-200 bg-white px-3 py-1.5 text-xs font-semibold text-amber-700 transition hover:border-amber-400 hover:bg-amber-50 disabled:opacity-50"
      : "rounded-full border border-amber-200 bg-white px-3.5 py-2 text-xs font-semibold text-amber-700 transition hover:border-amber-400 hover:bg-amber-50 disabled:opacity-50");

  return (
    <span className="relative flex flex-col gap-1">
      <span className="flex items-center gap-2">
        {featured && <FeaturedChip until={featuredUntil!} />}
        <button
          type="button"
          disabled={busy || !loaded}
          onClick={() => setOpen((v) => !v)}
          className={triggerCls}
        >
          {loaded ? triggerLabel : "…"}
        </button>
      </span>

      {/* The tier menu (0018). A transparent backdrop closes it on any
          outside click; the menu sits above the backdrop. */}
      {open && tiers && (
        <>
          <div
            className="fixed inset-0 z-30"
            aria-hidden
            onClick={() => setOpen(false)}
          />
          <div className="absolute right-0 top-full z-40 mt-1 w-60 rounded-xl border border-zinc-200 bg-white p-1 shadow-xl">
            <p className="px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
              Featured Ad
            </p>
            {[
              { days: 7, kobo: tiers.f7 },
              { days: 14, kobo: tiers.f14 },
              { days: 30, kobo: tiers.f30 },
            ].map((t) => (
              <button
                key={t.days}
                type="button"
                disabled={busy}
                onClick={() => void boost("featured_ad", t.days)}
                className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
              >
                <span>⭐ Featured · {t.days} days</span>
                <span className="text-emerald-700">{price(t.kobo)}</span>
              </button>
            ))}
            <p className="px-3 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
              Top Ad
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={() => void boost("top_ad")}
              className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
            >
              <span>🔝 Top Ad · {tiers.topDays} days</span>
              <span className="text-emerald-700">{price(tiers.top)}</span>
            </button>
            <p className="px-3 pb-2 pt-2 text-[10px] leading-relaxed text-zinc-400">
              Top Ad ranks your ad higher in search results. Featured sits
              above it on the homepage.
            </p>
          </div>
        </>
      )}

      {error && <span className="text-[11px] text-red-600">{error}</span>}
    </span>
  );
}
