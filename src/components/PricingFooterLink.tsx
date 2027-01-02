"use client";

import Link from "next/link";
import { usePricingPublic } from "@/lib/pricing";

/**
 * The footer's Pricing link, gated by the admin switch (RUN-34).
 * Lives as its own component because Footer is a `"use cache"` server
 * component — it can render a client leaf, it just can't call this hook.
 */
export default function PricingFooterLink() {
  const pricingPublic = usePricingPublic();
  if (!pricingPublic) return null;
  return (
    <Link href="/pricing" className="hover:text-emerald-700">
      Pricing
    </Link>
  );
}
