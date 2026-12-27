"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { formatPrice, listingCoverImage, timeAgo, type Listing } from "@/lib/listings";
import { postingState } from "@/lib/payments";
import FeatureButton from "@/components/FeatureButton";
import GoProButton from "@/components/GoProButton";
import PaymentReturn from "@/components/PaymentReturn";

type TabKey = "all" | "active" | "pending" | "sold" | "removed";

const TABS: { key: TabKey; label: string }[] = [
  { key: "all", label: "All" },
  { key: "active", label: "Active" },
  { key: "pending", label: "In review" },
  { key: "sold", label: "Sold" },
  { key: "removed", label: "Removed" },
];

function StatCard({
  label,
  value,
  accent = "text-zinc-900",
}: {
  label: string;
  value: number;
  accent?: string;
}) {
  return (
    <div className="card p-3.5">
      <p className={`text-2xl font-extrabold ${accent}`}>{value}</p>
      <p className="mt-0.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
        {label}
      </p>
    </div>
  );
}

export default function MyAdsPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [listings, setListings] = useState<Listing[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [fetching, setFetching] = useState(true);
  const [admin, setAdmin] = useState<{ pending: number } | null>(null);
  const [tab, setTab] = useState<TabKey>("all");
  // Bumped after a payment returns so the list (and its boost buttons)
  // re-reads fresh rows without touching the fetch effect's shape.
  const [reloadKey, setReloadKey] = useState(0);
  // C4: allowance usage — null (renders nothing) while the plan is
  // unlimited, which is the launch state.
  const [gate, setGate] = useState<{
    allowance: number;
    used: number;
    credits: number;
  } | null>(null);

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
  }, [user, reloadKey]);

  // C4 — free-allowance usage line (0015). my_posting_state needs no
  // category here; errors (signed out, migration missing) just hide it.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      const g = await postingState();
      if (cancelled || !g) return;
      if (g.allowance > 0 || g.credits > 0) {
        setGate({ allowance: g.allowance, used: g.used, credits: g.credits });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, reloadKey]);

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

  const counts: Record<TabKey, number> = {
    all: listings.length,
    active: listings.filter((l) => l.status === "active").length,
    pending: listings.filter((l) => l.status === "pending").length,
    sold: listings.filter((l) => l.status === "sold").length,
    removed: listings.filter((l) => l.status === "removed").length,
  };
  const visible =
    tab === "all" ? listings : listings.filter((l) => l.status === tab);

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-8 sm:py-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
            My ads
          </h1>
          <p className="mt-1 text-sm text-zinc-500">
            Manage your listings, mark items as sold, or edit the details.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <GoProButton showStatus />
          {admin && (
            <Link
              href="/admin"
              className="btn btn-ghost px-4 py-2.5 text-xs"
            >
              🛠 Moderation
              {admin.pending > 0 ? ` (${admin.pending})` : ""}
            </Link>
          )}
          <Link href="/post" className="btn btn-primary px-4 py-2.5 text-xs">
            + New ad
          </Link>
        </div>
      </div>

      {/* Coming back from Paystack: banner + fresh rows */}
      <PaymentReturn
        message="✅ Payment received — thanks!"
        onReturn={() => setReloadKey((k) => k + 1)}
      />

      {/* Stats */}
      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="Total ads" value={counts.all} />
        <StatCard label="Active" value={counts.active} accent="text-emerald-700" />
        <StatCard label="In review" value={counts.pending} accent="text-amber-600" />
        <StatCard label="Sold" value={counts.sold} />
      </div>

      {/* C4 — allowance usage (hidden while the plan is unlimited) */}
      {gate && (gate.allowance > 0 || gate.credits > 0) && (
        <p className="mt-3 text-xs text-zinc-500">
          {gate.allowance > 0 && (
            <>
              Free ads:{" "}
              <strong className="text-zinc-700">
                {gate.used}/{gate.allowance}
              </strong>{" "}
              used{gate.credits > 0 ? " · " : ""}
            </>
          )}
          {gate.credits > 0 && (
            <>
              {gate.credits} pack credit{gate.credits === 1 ? "" : "s"} available
            </>
          )}
        </p>
      )}

      {status && (
        <div className="mt-4 rounded-xl border border-zinc-200 bg-zinc-100 p-3 text-sm text-zinc-700">
          {status}
        </div>
      )}

      {/* Status tabs */}
      <div
        role="tablist"
        aria-label="Filter ads by status"
        className="no-scrollbar mt-6 flex gap-2 overflow-x-auto pb-1"
      >
        {TABS.map((t) => {
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(t.key)}
              className={`chip shrink-0 ${active ? "chip-active" : ""}`}
            >
              {t.label}
              <span
                className={`ml-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                  active ? "bg-white/20 text-white" : "bg-zinc-100 text-zinc-500"
                }`}
              >
                {counts[t.key]}
              </span>
            </button>
          );
        })}
      </div>

      {fetching && (
        <div className="mt-6 flex flex-col gap-3">
          {Array.from({ length: 2 }).map((_, i) => (
            <div
              key={i}
              className="h-28 animate-pulse rounded-2xl border border-zinc-200 bg-white"
            />
          ))}
        </div>
      )}

      {!fetching && listings.length === 0 && (
        <div className="mt-8 rounded-2xl border border-dashed border-zinc-300 bg-white p-10 text-center">
          <p className="text-4xl">📦</p>
          <p className="mt-3 font-semibold">
            You haven&apos;t posted anything yet
          </p>
          <p className="mt-1 text-sm text-zinc-600">
            Selling something? It only takes a couple of minutes.
          </p>
          <Link href="/post" className="btn btn-primary mt-4">
            Post your first ad — free →
          </Link>
        </div>
      )}

      {!fetching && listings.length > 0 && visible.length === 0 && (
        <div className="mt-8 rounded-2xl border border-dashed border-zinc-300 bg-white p-8 text-center text-sm text-zinc-500">
          No ads in &ldquo;{TABS.find((t) => t.key === tab)?.label}&rdquo;.
        </div>
      )}

      {!fetching && visible.length > 0 && (
        <ul className="mt-4 flex flex-col gap-3">
          {visible.map((listing) => {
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
                className="card flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:gap-4"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3.5">
                  <Link
                    href={`/listings/${listing.id}`}
                    className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-zinc-100"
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
                        className="truncate text-sm font-semibold text-zinc-900 hover:text-emerald-700"
                      >
                        {listing.title}
                      </Link>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                    </div>
                    <p className="mt-1 text-base font-bold text-emerald-700">
                      {formatPrice(listing.price)}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-zinc-500">
                      {listing.category}
                      {listing.location ? ` · ${listing.location}` : ""} ·{" "}
                      {timeAgo(listing.created_at)}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 sm:shrink-0 sm:flex-col">
                  {listing.status === "active" && (
                    <FeatureButton
                      listingId={listing.id}
                      ownerId={listing.user_id}
                      featuredUntil={listing.featured_until}
                      onGranted={() => setReloadKey((k) => k + 1)}
                    />
                  )}
                  <Link
                    href={`/my-ads/${listing.id}/edit`}
                    className="btn btn-ghost px-3.5 py-2 text-xs"
                  >
                    Edit
                  </Link>
                  {(listing.status === "active" || listing.status === "sold") && (
                    <button
                      type="button"
                      onClick={() => markSold(listing)}
                      className="rounded-full border border-zinc-200 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-700 transition hover:border-emerald-500 hover:text-emerald-700"
                    >
                      {listing.status === "sold" ? "Relist" : "Mark sold"}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => removeAd(listing)}
                    className="rounded-full border border-red-200 bg-white px-3.5 py-2 text-xs font-semibold text-red-600 transition hover:bg-red-50"
                  >
                    Delete
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
