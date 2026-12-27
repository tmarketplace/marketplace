"use client";

// C3 — the Pro seller upgrade. Shows the live price from premium_settings,
// runs the shared checkout (₦0 at launch → instant grant), and flips to the
// badge when the seller already is Pro. `sellerId` pins it to one profile
// (only that seller may upgrade from their own page); without it any
// signed-in user sees it (My ads header, `showStatus` renders the badge
// there too — the seller page shows its own server-rendered chip).
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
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
  const [priceKobo, setPriceKobo] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const targetId = sellerId ?? user?.id ?? null;
  const mine = !!user && (!sellerId || user.id === sellerId);
  const visible = mine && !!targetId;

  useEffect(() => {
    // No setState here: the render guards (`visible`) already hide a stale
    // value, and the initial state is null.
    if (!visible || !targetId) return;
    let cancelled = false;
    (async () => {
      const [{ data: isPro }, { data: settings }] = await Promise.all([
        supabase.rpc("is_pro_seller", { p_user_id: targetId }),
        supabase.from("premium_settings").select("pro_kobo").maybeSingle(),
      ]);
      if (cancelled) return;
      setPro(!!isPro);
      if (settings) setPriceKobo(Number(settings.pro_kobo));
    })();
    return () => {
      cancelled = true;
    };
  }, [visible, targetId]);

  if (!visible) return null;

  if (pro) {
    // The seller page renders its own server-side chip; only show ours
    // where there is no server data (My ads header).
    if (!showStatus) return null;
    return (
      <span className="inline-block rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-700">
        ⭐ Pro seller
      </span>
    );
  }

  async function upgrade() {
    setBusy(true);
    setError(null);
    const result = await startCheckout({
      purpose: "pro_seller",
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

  const label =
    priceKobo === null
      ? "⭐ Go Pro"
      : priceKobo > 0
        ? `⭐ Go Pro — ${koboToNaira(priceKobo)}/30 days`
        : "⭐ Go Pro — Free";

  return (
    <span className="flex flex-col gap-1">
      <button
        type="button"
        disabled={busy}
        onClick={() => void upgrade()}
        className="btn btn-primary px-4 py-2.5 text-xs disabled:opacity-50"
      >
        {busy ? "Working…" : label}
      </button>
      {error && <span className="text-[11px] text-red-600">{error}</span>}
    </span>
  );
}
