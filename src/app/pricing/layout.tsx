import { redirect } from "next/navigation";
import { connection } from "next/server";
import { pricingPagePublic } from "@/lib/pricing-flag";

// The flag is read per request, so this segment can never be prerendered —
// Next asks us to say so explicitly (blocking-prerender-dynamic). It only
// affects /pricing, which is a redirect anyway.
export const instant = false;

/**
 * The pricing page is OFF by default
 * (premium_settings.pricing_page_public, RUN-THIS-IN-SUPABASE-34.sql).
 *
 * The gate lives here, server-side, so the answer never depends on the
 * JavaScript that hides the links: a plain GET /pricing is served the
 * homepage instead of the pricing page. The links to /pricing are hidden by
 * the same flag on the client (Header, Footer, homepage CTA), so nobody
 * reaches a page that only exists when an admin switches it on.
 *
 * `connection()` keeps this per-request: flipping the admin switch takes
 * effect immediately, with no redeploy. There is deliberately no
 * generateMetadata() here — while the flag is off the page never renders,
 * so a robots meta would never be sent (and a build-time frozen `noindex`
 * would wrongly stick after the page is switched on).
 *
 * Known edge: the flag is read in the streamed part of the response, so the
 * status line is already 200 when the redirect is thrown. The redirect
 * travels in the RSC payload instead, and the Next client carries it out
 * (RedirectBoundary, plus the global unhandled-redirect handler) — verified
 * in a headless browser: /pricing ends up on / with all pricing markup
 * gone. /pricing is in no sitemap and nothing links to it, so the missing
 * 307 only affects a hand-typed URL. A true pre-render 307 would need
 * src/proxy.ts, which the Netlify edge bundler cannot compile from Windows
 * ("Cannot find module './chunks/[turbopack]_runtime.js'").
 */
export default async function PricingLayout({
  children,
}: LayoutProps<"/pricing">) {
  await connection();
  if (!(await pricingPagePublic())) redirect("/");
  return children;
}
