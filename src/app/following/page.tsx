"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { timeAgo, type Listing } from "@/lib/listings";
import { attachSellers } from "@/lib/sellers";
import ListingCard from "@/components/ListingCard";

type FollowedSeller = {
  id: string;
  full_name: string | null;
  verified: boolean;
  /** RUN-27 — absent until the SQL has run (no blue mark). */
  blue_verified?: boolean | null;
  created_at: string;
  /** When YOU started following (from the follows row, not the profile). */
  followed_at?: string;
};

/**
 * The sellers you follow (0022) plus their latest active ads — the
 * payoff for hitting Follow anywhere. Pre-RUN-15 the follows table
 * doesn't exist: the query errors, both lists stay empty, and the
 * empty state explains what to do (nothing breaks).
 */
export default function FollowingPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [sellers, setSellers] = useState<FollowedSeller[]>([]);
  const [ads, setAds] = useState<Listing[]>([]);
  const [fetching, setFetching] = useState(true);

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      const { data: rows } = await supabase
        .from("follows")
        .select("seller_id, created_at")
        .eq("follower_id", user.id);
      const ids = (rows ?? []).map((r) => r.seller_id);
      const followedAt = new Map(
        (rows ?? []).map((r) => [r.seller_id, r.created_at]),
      );
      let sellerRows: FollowedSeller[] = [];
      let adRows: Listing[] = [];
      if (ids.length > 0) {
        const [{ data: profs, error: profErr }, { data: lts }] = await Promise.all([
          supabase
            .from("profiles")
            .select("id, full_name, verified, created_at, blue_verified")
            .in("id", ids),
          supabase
            .from("listings")
            .select("*")
            .in("user_id", ids)
            .eq("status", "active")
            .order("created_at", { ascending: false })
            .limit(24),
        ]);
        // RUN-27 not run yet — retry without the blue-mark column
        let profRows = profs as FollowedSeller[] | null;
        if (profErr && /blue_verified/i.test(profErr.message)) {
          const retry = await supabase
            .from("profiles")
            .select("id, full_name, verified, created_at")
            .in("id", ids);
          profRows = retry.data as FollowedSeller[] | null;
        }
        sellerRows = (profRows ?? []).map((p) => ({
          ...p,
          followed_at: followedAt.get(p.id),
        }));
        adRows = await attachSellers((lts ?? []) as Listing[]);
      }
      if (cancelled) return;
      setSellers(sellerRows);
      setAds(adRows);
      setFetching(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8">
      <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
        Sellers you follow
      </h1>
      <p className="mt-1 text-sm text-zinc-600">
        Follow a seller from their profile and their newest ads land here.
      </p>

      {loading && (
        <div className="mt-8 flex flex-col gap-3">
          {Array.from({ length: 2 }).map((_, i) => (
            <div
              key={i}
              className="h-20 animate-pulse rounded-2xl border border-zinc-200 bg-white"
            />
          ))}
        </div>
      )}

      {!loading && !fetching && sellers.length === 0 && (
        <div className="mt-8 rounded-2xl border border-dashed border-zinc-300 bg-white p-10 text-center">
          <p className="text-4xl">👋</p>
          <p className="mt-3 font-semibold">You&apos;re not following anyone</p>
          <p className="mt-1 text-sm text-zinc-600">
            Open any seller&apos;s profile and press Follow to keep their ads
            one click away.
          </p>
          <Link href="/listings" className="btn btn-primary mt-4">
            Browse sellers →
          </Link>
        </div>
      )}

      {!loading && sellers.length > 0 && (
        <section className="mt-8" aria-label="Followed sellers">
          <ul className="flex flex-col gap-3">
            {sellers.map((s) => {
              const name = s.full_name?.trim() || "Tonlists member";
              return (
                <li key={s.id}>
                  <Link
                    href={`/seller/${s.id}`}
                    className="card flex items-center gap-3 p-4 transition hover:border-emerald-500"
                  >
                    <span
                      aria-hidden
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-sm font-bold text-emerald-800"
                    >
                      {name
                        .trim()
                        .split(/\s+/)
                        .slice(0, 2)
                        .map((w) => w[0]?.toUpperCase() ?? "")
                        .join("") || "T"}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-zinc-900">
                        <span className="truncate">{name}</span>
                        {/* RUN-27 — blue mark (Facebook-style), names only */}
                        {s.blue_verified && (
                          <span
                            title="Verified by Tonlists"
                            aria-label="Verified by Tonlists"
                            className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#1877f2] text-[10px] font-bold leading-none text-white"
                          >
                            ✓
                          </span>
                        )}
                        {s.verified && (
                          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                            ✓ Verified
                          </span>
                        )}
                      </span>
                      <span className="mt-0.5 block text-xs text-zinc-500">
                        Following since{" "}
                        {timeAgo(s.followed_at ?? s.created_at)} · view profile
                        →
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {!loading && ads.length > 0 && (
        <section className="mt-8" aria-label="Latest ads from followed sellers">
          <h2 className="text-lg font-bold tracking-tight text-zinc-900">
            Latest from them
          </h2>
          <div className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
            {ads.map((listing) => (
              <ListingCard key={listing.id} listing={listing} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
