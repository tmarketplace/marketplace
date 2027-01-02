import { redirect } from "next/navigation";
import { connection } from "next/server";
import { pricingPagePublic } from "@/lib/pricing-flag";

// This segment reads one flag from the database on every request, so it can
// never be prerendered — Next asks us to say so explicitly (blocking-
// prerender-dynamic). It only affects /pricing, which is a redirect anyway.
export const instant = false;

/**
 * The pricing page is OFF by default
 * (premium_settings.pricing_page_public, RUN-THIS-IN-SUPABASE-34.sql).
 *
 * The gate lives here, server-side, so a plain GET /pricing answers with a
 * real 307 before any JavaScript runs — curl-verifiable, and a crawler that
 * follows it lands on the homepage. The links to /pricing are hidden by the
 * same flag on the client (Header, Footer, homepage CTA), so nobody reaches
 * a page that only exists when an admin switches it on.
 *
 * `connection()` keeps this per-request: flipping the admin switch takes
 * effect immediately, with no redeploy. There is deliberately no
 * generateMetadata() here — while the flag is off the response is a
 * redirect with no body, so a robots meta would never be rendered (and a
 * build-time frozen `noindex` would wrongly stick after the page is
 * switched on).
 */
export default async function PricingLayout({
  children,
}: LayoutProps<"/pricing">) {
  await connection();
  if (!(await pricingPagePublic())) redirect("/");
  return children;
}
