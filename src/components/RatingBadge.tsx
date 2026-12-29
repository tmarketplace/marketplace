import { supabase } from "@/lib/supabase";
import Link from "next/link";

/**
 * "★ 4.8 (12 reviews) →" — the public average from seller_rating()
 * (0025, RUN-18), shown in the seller card on every ad page. Hidden
 * until RUN-18 has run (the RPC errors into null) and until the seller
 * has at least one review — a lone 5★ from one buyer is not yet a
 * pattern, but the count sits next to the average so visitors can
 * judge for themselves. With `href` (Wave 2) the badge becomes a link
 * to the seller's reviews — Jiji's "N reviews →". Server component:
 * one small query and no client JS, same pattern as ResponseBadge.
 */
export default async function RatingBadge({
  sellerId,
  href,
}: {
  sellerId: string;
  href?: string;
}) {
  const { data } = await supabase.rpc("seller_rating", {
    p_user_id: sellerId,
  });

  const row = Array.isArray(data) ? data[0] : data;
  const avg = Number(row?.avg_rating);
  const count = Number(row?.review_count);
  if (!row || !(count >= 1) || !Number.isFinite(avg)) return null;

  const badge = (
    <span className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-700">
      <span aria-hidden>★</span> {avg.toFixed(1)} (
      {count} review{count === 1 ? "" : "s"})
      {href ? " →" : ""}
    </span>
  );

  return href ? (
    <Link href={href} className="hover:opacity-80">
      {badge}
    </Link>
  ) : (
    badge
  );
}
