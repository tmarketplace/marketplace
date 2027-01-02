"use client";

// C3 + 0018 — the Pro seller upgrade: a menu with the two subscription
// lengths (monthly 30 days / annual 365 days) at their premium_settings
// prices, running the shared checkout (₦0 → instant grant). Before
// RUN-THIS-IN-SUPABASE-11.sql the annual column doesn't exist, so we
// fall back to the original single "Go Pro — ₦x/30 days" button.
//
// `sellerId` pins it to one profile (only that seller may upgrade from
// their own page); without it any signed-in user sees it (My ads header,
// `showStatus` renders the badge there too — the seller page shows its
// own server-rendered chip).
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { usePricingPublic } from "@/lib/pricing";
import { koboToNaira, startCheckout } from "@/lib/payments";
import { supabase } from "@/lib/supabase";

export default function GoProButton({
  sellerId,
  showStatus = false,
}: {
  sellerId?: string;
  showStatus?: boolean;
}) {
  const { user } = useAuth();
  const router = useRouter();
  const [pro, setPro] = useState<boolean | null>(null);
  const [monthly, setMonthly] = useState<number | null>(null);
  const [annual, setAnnual] = useState<number | null>(null);
  const [legacy, setLegacy] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // While /pricing is off there is nowhere to upgrade to: show the Pro
  // badge as pure status, never the buy menu (RUN-34).
  const pricingPublic = usePricingPublic();

  const targetId = sellerId ?? user?.id ?? null;
  const mine = !!user && (!sellerId || user.id === sellerId);
  const visible = mine && !!targetId;

  useEffect(() => {
    // No setState here: the render guards (`visible`) already hide a stale
    // value, and the initial state is null.
    if (!visible || !targetId) return;
    let cancelled = false;
    (async () => {
      const [{ data: isPro }, full] = await Promise.all([
        supabase.rpc("is_pro_seller", { p_user_id: targetId }),
        supabase
          .from("premium_settings")
          .select("pro_kobo, pro_annual_kobo")
          .maybeSingle(),
      ]);
      if (cancelled) return;
      setPro(!!isPro);
      if (!full.error && full.data) {
        setMonthly(Number(full.data.pro_kobo));
        setAnnual(Number(full.data.pro_annual_kobo));
        setLegacy(false);
        return;
      }
      // RUN-11 not run yet: monthly only (the original behaviour).
      const base = await supabase
        .from("premium_settings")
        .select("pro_kobo")
        .maybeSingle();
      if (cancelled) return;
      setMonthly(Number(base.data?.pro_kobo ?? 0));
      setLegacy(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [visible, targetId]);

  if (!visible) return null;

  // Upgrade CTAs are hidden while the pricing page is off — but a seller
  // who already paid keeps their badge (below).
  if (!pricingPublic && !pro) return null;

  async function upgrade(days: 30 | 365) {
    setOpen(false);
    setBusy(true);
    setError(null);
    const result = await startCheckout({
      purpose: "pro_seller",
      days,
      returnTo: window.location.pathname,
    });
    setBusy(false);
    if (result.status === "granted") {
      setPro(true);
      router.refresh();
    } else if (result.status !== "checkout") {
      setError(result.error);
    }
  }

  const loaded = monthly !== null || legacy;
  const legacyLabel =
    monthly === null
      ? "⭐ Go Pro"
      : monthly > 0
        ? `⭐ Go Pro — ${koboToNaira(monthly)}/30 days`
        : "⭐ Go Pro — Free";
  const label = legacy
    ? legacyLabel
    : busy
      ? "Working…"
      : "⭐ Go Pro";

  // Annual saving vs 12 monthly payments, when both prices are set.
  const yearlySave =
    annual !== null && monthly !== null && monthly > 0
      ? monthly * 12 - annual
      : 0;

  // Shared dropdown — the Pro user's badge below opens this same
  // picker so they can renew or switch to annual (a repeat purchase
  // stacks from the current end date, it never overlaps).
  const menu = open && monthly !== null && annual !== null && (
    <>
      <div
        className="fixed inset-0 z-30"
        aria-hidden
        onClick={() => setOpen(false)}
      />
      <div className="absolute right-0 top-full z-40 mt-1 w-60 rounded-xl border border-zinc-200 bg-white p-1 shadow-xl">
        <p className="px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
          {pro ? "Extend Pro" : "Pro seller"}
        </p>
        <button
          type="button"
          disabled={busy}
          onClick={() => void upgrade(30)}
          className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
        >
          <span>⭐ Monthly · 30 days</span>
          <span className="text-emerald-700">
            {monthly > 0 ? `${koboToNaira(monthly)}/mo` : "Free"}
          </span>
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void upgrade(365)}
          className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
        >
          <span>⭐ Annual · 365 days</span>
          <span className="text-emerald-700">
            {annual > 0 ? `${koboToNaira(annual)}/yr` : "Free"}
          </span>
        </button>
        {yearlySave > 0 && (
          <p className="px-3 pb-2 pt-2 text-[10px] leading-relaxed text-emerald-700">
            Annual saves you {koboToNaira(yearlySave)} a year.
          </p>
        )}
        <p className="px-3 pb-2 pt-1 text-[10px] leading-relaxed text-zinc-400">
          {pro
            ? "Adds to the end of your current Pro time."
            : "Pro badge, more active ads, analytics and discounted promotions."}
        </p>
      </div>
    </>
  );

  // The seller page renders its own server-side chip; only show ours
  // where there is no server data (My ads header).
  if (pro && !showStatus) return null;

  // Pricing page off: the badge is status, not a door — no renewal menu.
  if (pro && !pricingPublic) {
    return (
      <span className="inline-block rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-700">
        ⭐ Pro seller
      </span>
    );
  }

  if (pro) {
    // Already Pro: the badge doubles as the plan picker — renewing or
    // switching to annual extends the same subscription.
    return (
      <span className="relative flex flex-col gap-1">
        <button
          type="button"
          disabled={busy || !loaded}
          onClick={() => (legacy ? void upgrade(30) : setOpen((v) => !v))}
          className="inline-block rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-700 hover:border-amber-300 disabled:opacity-50"
        >
          ⭐ Pro seller {busy ? "…" : "▾"}
        </button>
        {menu}
        {error && <span className="text-[11px] text-red-600">{error}</span>}
      </span>
    );
  }

  return (
    <span className="relative flex flex-col gap-1">
      <button
        type="button"
        disabled={busy || !loaded}
        onClick={() => (legacy ? void upgrade(30) : setOpen((v) => !v))}
        className="btn btn-primary px-4 py-2.5 text-xs disabled:opacity-50"
      >
        {loaded ? label : "…"}
      </button>
      {menu}
      {error && <span className="text-[11px] text-red-600">{error}</span>}
    </span>
  );
}
