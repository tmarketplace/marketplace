import { supabase } from "@/lib/supabase";

/**
 * "⚡ usually replies in ~2h" — computed from real chat reply times
 * by seller_response_stats() (0023, RUN-16): buyer messages the
 * seller answered next, within 48h, over the last 90 days. Hidden
 * below 3 replies (one lucky answer is not a habit) and hidden
 * entirely until RUN-16 has run — the RPC errors into null and this
 * renders nothing. Server component: both the profile page and the
 * ad page are server-rendered, so the badge costs one small query
 * and no client JS.
 */
export default async function ResponseBadge({
  sellerId,
}: {
  sellerId: string;
}) {
  const { data } = await supabase.rpc("seller_response_stats", {
    p_user_id: sellerId,
  });

  const row = Array.isArray(data) ? data[0] : data;
  const minutes = Number(row?.avg_minutes);
  const replies = Number(row?.reply_count);
  if (!row || !(replies >= 3) || !Number.isFinite(minutes)) return null;

  const label =
    minutes < 60
      ? `~${Math.max(1, Math.round(minutes))} min`
      : minutes < 60 * 24
        ? `~${Math.round(minutes / 60)} h`
        : `~${Math.round(minutes / (60 * 24))} d`;

  return (
    <span className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-xs font-medium text-sky-700">
      <span aria-hidden>⚡</span> Usually replies in {label}
    </span>
  );
}
