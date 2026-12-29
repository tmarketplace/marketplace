"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import type { Listing } from "@/lib/listings";
import { attachSellers } from "@/lib/sellers";
import ListingCard from "@/components/ListingCard";

type SavedRow = {
  listing_id: string;
  created_at: string;
  /** The saved ad — null when RLS hides it (removed/queued/sold). */
  listings: Listing | null;
};

/**
 * The buyer's private wishlist (0023): every ad they pressed ♡ on.
 * Saves are RLS-private, so this can only ever be your own list.
 * Ads that vanished keep their row as a muted "no longer available"
 * line you can dismiss — nothing silently disappears. Pre-RUN-16
 * the table doesn't exist: the query errors into the empty state.
 */
export default function SavedPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [rows, setRows] = useState<SavedRow[]>([]);
  const [fetching, setFetching] = useState(true);

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from("saves")
        .select("listing_id, created_at, listings(*)")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false });
      if (cancelled) return;
      const raw = (data as unknown as SavedRow[]) ?? [];
      // Card trust line (✓ Verified · tenure) — one lookup for every
      // saved ad; see src/lib/sellers.ts.
      await attachSellers(
        raw.flatMap((r) => (r.listings ? [r.listings] : [])),
      );
      setRows(raw);
      setFetching(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  async function removeSaved(listingId: string) {
    if (!user) return;
    const { error } = await supabase
      .from("saves")
      .delete()
      .eq("user_id", user.id)
      .eq("listing_id", listingId);
    if (!error) setRows((r) => r.filter((x) => x.listing_id !== listingId));
  }

  const available: Listing[] = rows.flatMap((r) =>
    r.listings ? [r.listings] : [],
  );
  const gone = rows.filter((r) => !r.listings);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8">
      <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
        Saved ads
      </h1>
      <p className="mt-1 text-sm text-zinc-600">
        Ads you saved for later — only you can ever see this list.
      </p>

      {loading && (
        <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="aspect-[4/3] animate-pulse rounded-2xl bg-zinc-100"
            />
          ))}
        </div>
      )}

      {!loading && !fetching && rows.length === 0 && (
        <div className="mt-8 rounded-2xl border border-dashed border-zinc-300 bg-white p-10 text-center">
          <p className="text-4xl">♡</p>
          <p className="mt-3 font-semibold">Nothing saved yet</p>
          <p className="mt-1 text-sm text-zinc-600">
            Press <span className="font-medium">♡ Save this ad</span> on any ad
            you&apos;re comparing — it&apos;ll wait for you here.
          </p>
          <Link href="/listings" className="btn btn-primary mt-4">
            Browse ads →
          </Link>
        </div>
      )}

      {available.length > 0 && (
        <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
          {available.map((listing) => (
            <ListingCard key={listing.id} listing={listing} />
          ))}
        </div>
      )}

      {gone.length > 0 && (
        <ul className="mt-6 flex flex-col gap-2" aria-label="No longer available">
          {gone.map((r) => (
            <li
              key={r.listing_id}
              className="flex items-center justify-between rounded-xl border border-dashed border-zinc-300 bg-white px-4 py-3 text-sm text-zinc-500"
            >
              <span>This ad is no longer available</span>
              <button
                onClick={() => removeSaved(r.listing_id)}
                aria-label="Remove from saved"
                className="rounded-lg px-2 py-1 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-600"
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
