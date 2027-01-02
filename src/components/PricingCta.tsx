"use client";

import Link from "next/link";
import { usePricingPublic } from "@/lib/pricing";

/**
 * Homepage "Advertise on Tonlists" block — the self-serve entry point to
 * every paid product, all of which live on /pricing. Hidden (with the whole
 * section) while the pricing page is switched off, so the homepage never
 * advertises a page that redirects home.
 */
export default function PricingCta() {
  const pricingPublic = usePricingPublic();
  if (!pricingPublic) return null;

  return (
    <section className="mx-auto w-full max-w-6xl px-4 pt-6">
      <div className="flex flex-col gap-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-bold tracking-tight text-zinc-900">
            Advertise on Tonlists
          </h2>
          <p className="mt-1 max-w-xl text-sm text-zinc-600">
            Put your business in front of thousands of buyers — homepage and
            category banner spots, plus Featured and Top Ads that push your
            listings to the top.
          </p>
        </div>
        <Link
          href="/pricing#advertising"
          className="btn btn-primary shrink-0 px-5 py-2.5 text-sm"
        >
          See advertising options →
        </Link>
      </div>
    </section>
  );
}
