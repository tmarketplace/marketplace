"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { formatPrice, listingCoverImage, timeAgo, type Listing } from "@/lib/listings";

export default function MyAdsPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [listings, setListings] = useState<Listing[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [fetching, setFetching] = useState(true);
  const [admin, setAdmin] = useState<{ pending: number } | null>(null);

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);

  // Admins get a shortcut to the review queue (with the waiting count).
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      const { data: isStaff } = await supabase.rpc("is_admin");
      if (cancelled || !isStaff) return;
      const { count } = await supabase
        .from("listings")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending");
      if (!cancelled) setAdmin({ pending: count ?? 0 });
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    if (!user) return;
    setFetching(true);
    supabase
      .from("listings")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .then(({ data }) => {
        setListings(data ?? []);
        setFetching(false);
      });
  }, [user]);

  async function markSold(listing: Listing) {
    setStatus(null);
    const next = listing.status === "sold" ? "active" : "sold";
    const { error } = await supabase
      .from("listings")
      .update({ status: next })
      .eq("id", listing.id);
    if (error) {
      setStatus(`Error: ${error.message}`);
      return;
    }
    setListings((prev) =>
      prev.map((l) => (l.id === listing.id ? { ...l, status: next } : l)),
    );
  }

  async function removeAd(listing: Listing) {
    if (!confirm(`Delete "${listing.title}"? This cannot be undone.`)) return;
    setStatus(null);
    const { error } = await supabase
      .from("listings")
      .delete()
      .eq("id", listing.id);
    if (error) {
      setStatus(`Error: ${error.message}`);
      return;
    }
    setListings((prev) => prev.filter((l) => l.id !== listing.id));
  }

  if (loading || !user) {
    return (
      <div className="flex flex-1 items-center justify-center py-24 text-sm text-zinc-500">
        Loading…
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">My ads</h1>
        <div className="flex items-center gap-2">
          {admin && (
            <Link
              href="/admin"
              className="rounded-full border border-zinc-300 px-4 py-2 text-sm font-medium hover:border-emerald-600"
            >
              🛠 Moderation
              {admin.pending > 0 ? ` (${admin.pending})` : ""}
            </Link>
          )}
          <Link
            href="/post"
            className="rounded-full bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
          >
            + New ad
          </Link>
        </div>
      </div>

      {status && (
        <div className="mt-4 rounded-lg bg-zinc-100 border border-zinc-200 p-3 text-sm text-zinc-700">
          {status}
        </div>
      )}

      {fetching && <p className="mt-6 text-sm text-zinc-500">Loading your ads…</p>}

      {!fetching && listings.length === 0 && (
        <div className="mt-8 rounded-lg border border-dashed border-zinc-300 bg-white p-10 text-center">
          <p className="text-4xl">📦</p>
          <p className="mt-3 font-medium">You haven&apos;t posted anything yet</p>
          <Link href="/post" className="mt-2 inline-block text-sm font-medium text-emerald-700">
            Post your first ad — free →
          </Link>
        </div>
      )}

      <ul className="mt-6 flex flex-col gap-3">
        {listings.map((listing) => {
          const imageUrl = listingCoverImage(listing);
          const badge =
            listing.status === "pending"
              ? {
                  label: "In review",
                  cls: "border border-amber-200 bg-amber-50 text-amber-700",
                }
              : listing.status === "removed"
                ? {
                    label: "Removed",
                    cls: "border border-red-200 bg-red-50 text-red-700",
                  }
                : listing.status === "sold"
                  ? { label: "Sold", cls: "bg-zinc-200 text-zinc-700" }
                  : {
                      label: "Active",
                      cls: "bg-emerald-50 text-emerald-700 border border-emerald-200",
                    };
          return (
            <li
              key={listing.id}
              className="flex gap-4 rounded-xl border border-zinc-200 bg-white p-3 shadow-sm"
            >
              <Link
                href={`/listings/${listing.id}`}
                className="h-20 w-20 shrink-0 overflow-hidden rounded-lg bg-zinc-100 flex items-center justify-center"
              >
                {imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={imageUrl}
                    alt={listing.title}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="text-2xl">🏷️</span>
                )}
              </Link>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/listings/${listing.id}`}
                    className="truncate text-sm font-medium hover:text-emerald-700"
                  >
                    {listing.title}
                  </Link>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${badge.cls}`}
                  >
                    {badge.label}
                  </span>
                </div>
                <p className="mt-0.5 text-sm font-semibold text-emerald-700">
                  {formatPrice(listing.price)}
                </p>
                <p className="text-xs text-zinc-500">{timeAgo(listing.created_at)}</p>
              </div>

              <div className="flex flex-col gap-1.5 justify-center">
                <Link
                  href={`/my-ads/${listing.id}/edit`}
                  className="rounded-lg border border-zinc-300 px-3 py-1.5 text-center text-xs font-medium hover:border-emerald-600"
                >
                  Edit
                </Link>
                {(listing.status === "active" || listing.status === "sold") && (
                  <button
                    onClick={() => markSold(listing)}
                    className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium hover:border-emerald-600"
                  >
                    {listing.status === "sold" ? "Relist" : "Mark sold"}
                  </button>
                )}
                <button
                  onClick={() => removeAd(listing)}
                  className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50"
                >
                  Delete
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
