"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";

/**
 * Save / unsave an ad — the buyer's private wishlist (0023). Saves
 * are RLS-private: only your own rows ever come back, so this only
 * ever asks about YOUR save. Pre-RUN-16 the table doesn't exist:
 * the read errors into "not saved" and a click simply doesn't
 * persist — the page keeps working either way.
 */
export default function SaveButton({ listingId }: { listingId: string }) {
  const { user, loading } = useAuth();
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from("saves")
        .select("listing_id")
        .eq("user_id", user.id)
        .eq("listing_id", listingId)
        .maybeSingle();
      if (!cancelled && data) setSaved(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [user, listingId]);

  async function toggle() {
    if (!user || busy) return;
    setBusy(true);
    if (saved) {
      const { error } = await supabase
        .from("saves")
        .delete()
        .eq("user_id", user.id)
        .eq("listing_id", listingId);
      if (!error) setSaved(false);
    } else {
      // ignoreDuplicates: the primary key makes double-clicks a
      // silent no-op instead of an error.
      const { error } = await supabase.from("saves").upsert(
        { user_id: user.id, listing_id: listingId },
        { onConflict: "user_id,listing_id", ignoreDuplicates: true },
      );
      if (!error) setSaved(true);
    }
    setBusy(false);
  }

  const base =
    "flex w-full items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-semibold transition";

  if (loading) {
    return (
      <div
        aria-hidden
        className="h-10 w-full animate-pulse rounded-xl bg-zinc-200"
      />
    );
  }

  if (!user) {
    return (
      <Link
        href="/signup"
        className={`${base} border border-zinc-300 bg-white text-zinc-700 hover:border-zinc-400`}
      >
        ♡ Sign up to save ads
      </Link>
    );
  }

  return (
    <button
      onClick={toggle}
      disabled={busy}
      className={
        saved
          ? `${base} border border-emerald-300 bg-emerald-50 text-emerald-700 hover:border-emerald-400`
          : `${base} border border-zinc-300 bg-white text-zinc-700 hover:border-zinc-400`
      }
    >
      {busy ? "…" : saved ? "♥ Saved — view later" : "♡ Save this ad"}
    </button>
  );
}
