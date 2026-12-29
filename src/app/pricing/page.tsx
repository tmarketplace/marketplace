"use client";

// /pricing (0018) — the public package catalogue the owner asked for:
// Featured Ad tiers (7/14/30 days), Top Ad, Pro monthly/annual and
// Banner advertising, all at the live prices from premium_settings
// (public read — never hard-coded). Featured/Top CTAs hand off to My ads
// (a boost needs an ad to attach to, and the boost menu lives there);
// Pro and Banner run the shared checkout right here. Before
// RUN-THIS-IN-SUPABASE-11.sql the new price columns don't exist, so
// those cards show "—" and their buttons stay disabled.
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import PaymentReturn from "@/components/PaymentReturn";
import { useAuth } from "@/lib/auth";
import { koboToNaira, startCheckout } from "@/lib/payments";
import { supabase } from "@/lib/supabase";

type Prices = {
  featured_7_kobo?: number;
  featured_14_kobo?: number;
  featured_kobo?: number;
  pro_kobo?: number;
  pro_annual_kobo?: number;
  top_ad_kobo?: number;
  top_ad_days?: number;
  banner_kobo?: number;
};

const cardCls = "flex flex-col rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm";
const benefitCls = "mt-3 flex flex-col gap-1.5 text-sm text-zinc-600";
const ctaCls = "btn btn-primary mt-5 w-full justify-center px-4 py-2.5 text-sm";

function Benefit({ children }: { children: React.ReactNode }) {
  return (
    <span className="flex items-start gap-2">
      <span aria-hidden className="mt-0.5 text-emerald-600">✓</span>
      <span>{children}</span>
    </span>
  );
}

function Section({
  title,
  intro,
  id,
  children,
}: {
  title: string;
  intro: string;
  id?: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id}>
      <h2 className="text-xl font-bold tracking-tight text-zinc-900">{title}</h2>
      <p className="mt-1 max-w-2xl text-sm text-zinc-500">{intro}</p>
      <div className="mt-5">{children}</div>
    </section>
  );
}

export default function PricingPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [prices, setPrices] = useState<Prices | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const full = await supabase
        .from("premium_settings")
        .select(
          "featured_7_kobo, featured_14_kobo, featured_kobo, pro_kobo, pro_annual_kobo, top_ad_kobo, top_ad_days, banner_kobo",
        )
        .maybeSingle();
      if (cancelled) return;
      if (!full.error && full.data) {
        setPrices(full.data as Prices);
        return;
      }
      // RUN-11 not run yet: only the original two price columns exist.
      const base = await supabase
        .from("premium_settings")
        .select("featured_kobo, pro_kobo")
        .maybeSingle();
      if (!cancelled) setPrices((base.data as Prices | null) ?? {});
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // The new columns (0018) — until they exist, their cards show "—".
  const ready =
    prices != null &&
    prices.featured_7_kobo !== undefined &&
    prices.pro_annual_kobo !== undefined &&
    prices.top_ad_kobo !== undefined &&
    prices.banner_kobo !== undefined;

  const money = (kobo: number | undefined) =>
    kobo === undefined ? "—" : kobo > 0 ? koboToNaira(kobo) : "Free";

  async function buy(purpose: "pro_seller" | "banner_ad", days?: 30 | 365) {
    setBusy(true);
    setNotice(null);
    const result = await startCheckout({
      purpose,
      ...(days !== undefined ? { days } : {}),
      returnTo: "/pricing",
    });
    setBusy(false);
    if (result.status === "granted") {
      setNotice(
        purpose === "banner_ad"
          ? "✅ Banner request received — we'll be in touch to schedule it."
          : "✅ Pro activated — your badge is live!",
      );
      router.refresh();
    } else if (result.status !== "checkout") {
      setNotice(result.error);
    }
  }

  const signIn = (
    <Link href="/login" className={ctaCls}>
      Sign in to upgrade
    </Link>
  );

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <PaymentReturn message="✅ Payment received — your order is confirmed." />

      <div className="text-center">
        <h1 className="text-3xl font-extrabold tracking-tight text-zinc-900">
          Packages that push your ads further
        </h1>
        <p className="mx-auto mt-2 max-w-2xl text-sm text-zinc-500">
          Posting an ad on Tonlists is free — forever. These packages are
          optional promotion for sellers and businesses who want more
          eyes on their listings.
        </p>
      </div>

      {notice && (
        <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-center text-sm text-emerald-800">
          {notice}
        </div>
      )}

      <div className="mt-10 space-y-12">
        {/* ---------------- Featured Ad ×3 ---------------- */}
        <Section
          title="Featured Ads"
          intro="Sellers pay to push individual adverts into prominent positions — the homepage, the featured listings section, and a badge on the ad itself."
        >
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[
              { days: 7, kobo: prices?.featured_7_kobo },
              { days: 14, kobo: prices?.featured_14_kobo },
              { days: 30, kobo: prices?.featured_kobo, popular: true },
            ].map((tier) => (
              <div
                key={tier.days}
                className={`${cardCls} ${
                  tier.popular
                    ? "border-emerald-400 ring-1 ring-emerald-400"
                    : ""
                }`}
              >
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-zinc-900">
                    Featured Ad {tier.days}
                  </h3>
                  {tier.popular && (
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700">
                      Most popular
                    </span>
                  )}
                </div>
                <p className="mt-2 text-2xl font-extrabold text-emerald-700">
                  {money(tier.kobo)}
                  <span className="text-xs font-medium text-zinc-400">
                    {" "}
                    / {tier.days} days
                  </span>
                </p>
                <div className={benefitCls}>
                  <Benefit>Homepage placement</Benefit>
                  <Benefit>Featured listings section</Benefit>
                  <Benefit>Featured badge on your ad</Benefit>
                </div>
                <Link href="/my-ads" className={ctaCls}>
                  Feature an ad →
                </Link>
              </div>
            ))}
          </div>
        </Section>

        {/* ---------------- Top Ad ---------------- */}
        <Section
          title="Top Ad"
          intro="Sellers pay to move their adverts higher in relevant search results — a time-limited boost that ranks above every normal ad, just below Featured."
        >
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className={cardCls}>
              <h3 className="font-semibold text-zinc-900">Top Ad</h3>
              <p className="mt-2 text-2xl font-extrabold text-emerald-700">
                {money(prices?.top_ad_kobo)}
                <span className="text-xs font-medium text-zinc-400">
                  {" "}
                  / {prices?.top_ad_days ?? 30} days
                </span>
              </p>
              <div className={benefitCls}>
                <Benefit>Higher search placement</Benefit>
                <Benefit>Category visibility</Benefit>
                <Benefit>Time-limited promotion</Benefit>
              </div>
              <Link href="/my-ads" className={ctaCls}>
                Boost an ad →
              </Link>
            </div>
            <div className="hidden rounded-2xl border border-dashed border-zinc-200 bg-zinc-50 p-5 sm:flex sm:flex-col sm:justify-center lg:col-span-2">
              <p className="text-sm leading-relaxed text-zinc-500">
                <strong className="text-zinc-700">How it works:</strong>{" "}
                pick the boost from any ad on{" "}
                <Link href="/my-ads" className="font-medium text-emerald-700 hover:underline">
                  My ads
                </Link>{" "}
                — your ad ranks above every non-boosted result in its
                category until the promotion ends, then drops back down
                automatically. No setup, no waiting.
              </p>
            </div>
          </div>
        </Section>

        {/* ---------------- Pro Seller ×2 ---------------- */}
        <Section
          title="Pro Seller"
          intro="A monthly or annual subscription for serious sellers — the badge, the room to post more, and the numbers behind your ads."
        >
          <div className="grid gap-4 sm:grid-cols-2">
            {[
              { label: "Monthly", days: 30 as const, kobo: prices?.pro_kobo },
              { label: "Annual", days: 365 as const, kobo: prices?.pro_annual_kobo },
            ].map((plan) => (
              <div key={plan.label} className={cardCls}>
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-zinc-900">
                    Pro Seller — {plan.label}
                  </h3>
                  <span className="text-xs font-medium text-zinc-400">
                    {plan.days} days
                  </span>
                </div>
                <p className="mt-2 text-2xl font-extrabold text-emerald-700">
                  {money(plan.kobo)}
                  <span className="text-xs font-medium text-zinc-400">
                    {" "}
                    / {plan.label === "Monthly" ? "month" : "year"}
                  </span>
                </p>
                <div className={benefitCls}>
                  <Benefit>Pro badge on your profile &amp; ads</Benefit>
                  <Benefit>More active adverts</Benefit>
                  <Benefit>Seller analytics</Benefit>
                  <Benefit>Discounted promotions</Benefit>
                  <Benefit>Professional storefront</Benefit>
                </div>
                {!ready && plan.days === 365 ? (
                  <span className={`${ctaCls} cursor-not-allowed border border-zinc-200 bg-zinc-100 text-zinc-400`}>
                    Coming soon
                  </span>
                ) : loading ? (
                  <button type="button" disabled className={`${ctaCls} opacity-60`}>
                    …
                  </button>
                ) : user ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void buy("pro_seller", plan.days)}
                    className={ctaCls}
                  >
                    {busy ? "Working…" : `Go Pro — ${plan.label}`}
                  </button>
                ) : (
                  signIn
                )}
              </div>
            ))}
          </div>
        </Section>

        {/* ---------------- Banner Advertising ---------------- */}
        <Section
          id="advertising"
          title="Banner Advertising"
          intro="Businesses pay to display banners on your platform — we run the campaign for you once the order is in."
        >
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className={cardCls}>
              <h3 className="font-semibold text-zinc-900">Banner advertising</h3>
              <p className="mt-2 text-2xl font-extrabold text-emerald-700">
                {money(prices?.banner_kobo)}
                <span className="text-xs font-medium text-zinc-400">
                  {" "}
                  / campaign
                </span>
              </p>
              <div className={benefitCls}>
                <Benefit>Homepage banners</Benefit>
                <Benefit>Category banners</Benefit>
                <Benefit>Sponsored business placements</Benefit>
              </div>
              {!ready ? (
                <span className={`${ctaCls} cursor-not-allowed border border-zinc-200 bg-zinc-100 text-zinc-400`}>
                  Coming soon
                </span>
              ) : loading ? (
                <button type="button" disabled className={`${ctaCls} opacity-60`}>
                  …
                </button>
              ) : user ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void buy("banner_ad")}
                  className={ctaCls}
                >
                  {busy ? "Working…" : "Order a banner"}
                </button>
              ) : (
                signIn
              )}
            </div>
            <div className="hidden rounded-2xl border border-dashed border-zinc-200 bg-zinc-50 p-5 sm:flex sm:flex-col sm:justify-center lg:col-span-2">
              <p className="text-sm leading-relaxed text-zinc-500">
                <strong className="text-zinc-700">Done for you:</strong>{" "}
                order and pay (bank transfer or card), send us your
                banner artwork, and we place it on the homepage or in
                your target category for the campaign window. Questions?{" "}
                <Link href="/post" className="font-medium text-emerald-700 hover:underline">
                  Start with a free ad
                </Link>{" "}
                and chat with us from there.
              </p>
            </div>
          </div>
        </Section>
      </div>

      <p className="mt-12 text-center text-xs text-zinc-400">
        All prices are in Naira (₦) and include VAT where applicable.
        Featured and Top boosts attach to one ad and stack if you buy
        twice — the clock extends, it never restarts.
      </p>
    </div>
  );
}
