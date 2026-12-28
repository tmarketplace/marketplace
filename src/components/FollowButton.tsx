"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";

/**
 * Follow / unfollow a seller (0022) with the public follower count.
 * Reads are public (follows are readable by anyone — counts are
 * social proof); writes go through RLS, so you can only ever add or
 * remove your own follow. Pre-RUN-15 the table doesn't exist yet:
 * the count stays hidden and a click simply doesn't persist — the
 * page keeps working either way.
 */
export default function FollowButton({ sellerId }: { sellerId: string }) {
  const { user, loading } = useAuth();
  const [followers, setFollowers] = useState<number | null>(null);
  const [following, setFollowing] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { count } = await supabase
        .from("follows")
        .select("follower_id", { count: "exact", head: true })
        .eq("seller_id", sellerId);
      if (cancelled) return;
      setFollowers(count); // null on error → the count line stays hidden
      if (user) {
        const { data } = await supabase
          .from("follows")
          .select("follower_id")
          .eq("seller_id", sellerId)
          .eq("follower_id", user.id)
          .maybeSingle();
        if (!cancelled) setFollowing(!!data);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sellerId, user]);

  async function toggle() {
    if (!user || busy) return;
    setBusy(true);
    if (following) {
      const { error } = await supabase
        .from("follows")
        .delete()
        .eq("seller_id", sellerId)
        .eq("follower_id", user.id);
      if (!error) {
        setFollowing(false);
        setFollowers((c) => (c === null ? null : Math.max(0, c - 1)));
      }
    } else {
      // ignoreDuplicates: the primary key makes double-clicks (and
      // double-follows) a silent no-op instead of an error.
      const { error } = await supabase.from("follows").upsert(
        { follower_id: user.id, seller_id: sellerId },
        { onConflict: "follower_id,seller_id", ignoreDuplicates: true },
      );
      if (!error) {
        setFollowing(true);
        setFollowers((c) => (c === null ? null : c + 1));
      }
    }
    setBusy(false);
  }

  const isSelf = user?.id === sellerId;
  const btnBase =
    "inline-flex items-center justify-center rounded-xl px-4 py-2.5 text-sm font-semibold transition";

  return (
    <div className="flex flex-col gap-1.5 sm:items-end">
      {followers !== null && (
        <p className="text-sm text-zinc-500">
          <span className="font-semibold text-zinc-700">{followers}</span>{" "}
          follower{followers === 1 ? "" : "s"}
        </p>
      )}

      {loading ? (
        <div
          aria-hidden
          className="h-10 w-28 animate-pulse rounded-xl bg-zinc-200"
        />
      ) : isSelf ? (
        <span
          className={`${btnBase} border border-zinc-200 bg-zinc-50 text-zinc-500`}
        >
          Your profile
        </span>
      ) : user ? (
        <button
          onClick={toggle}
          disabled={busy}
          className={
            following
              ? `${btnBase} border border-zinc-300 bg-white text-zinc-700 hover:border-zinc-400`
              : `${btnBase} bg-emerald-600 text-white hover:bg-emerald-700`
          }
        >
          {busy ? "…" : following ? "✓ Following" : "+ Follow"}
        </button>
      ) : (
        <Link
          href="/signup"
          className={`${btnBase} bg-emerald-600 text-white hover:bg-emerald-700`}
        >
          Sign up to follow
        </Link>
      )}
    </div>
  );
}
