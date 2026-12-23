"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { formatPrice, listingCoverImage, timeAgo, type Listing } from "@/lib/listings";

/** A listing plus the owner's identity — only ever returned to admins. */
type AdminAd = Listing & {
  owner_email: string | null;
  owner_name: string | null;
};

type AdminStats = {
  ads_total: number;
  ads_active: number;
  ads_pending: number;
  ads_sold: number;
  ads_removed: number;
  reports_open: number;
  users: number;
  conversations: number;
};

type ReportRow = {
  id: string;
  listing_id: string | null;
  reason: string;
  details: string | null;
  status: string;
  created_at: string;
  listing: { id: string; title: string; status: string } | null;
};

type Phase = "checking" | "setup" | "setup9" | "denied" | "ready";
type Tab = "queue" | "all" | "reports";
type AdStatusFilter = "all" | "active" | "pending" | "sold" | "removed";

const REPORT_BADGE: Record<string, string> = {
  open: "border border-amber-200 bg-amber-50 text-amber-700",
  reviewed: "border border-emerald-200 bg-emerald-50 text-emerald-700",
  dismissed: "bg-zinc-200 text-zinc-700",
};

const AD_BADGE: Record<string, string> = {
  active: "border border-emerald-200 bg-emerald-50 text-emerald-700",
  pending: "border border-amber-200 bg-amber-50 text-amber-700",
  sold: "border border-sky-200 bg-sky-50 text-sky-700",
  removed: "border border-zinc-200 bg-zinc-100 text-zinc-600",
};

const AD_LABEL: Record<string, string> = {
  active: "Live",
  pending: "In review",
  sold: "Sold",
  removed: "Hidden",
};

const STATUS_FILTERS: { id: AdStatusFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "active", label: "Live" },
  { id: "pending", label: "In review" },
  { id: "sold", label: "Sold" },
  { id: "removed", label: "Hidden" },
];

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-3 text-center shadow-sm">
      <p className="text-xl font-bold text-zinc-900">{value}</p>
      <p className="mt-0.5 text-[11px] font-medium uppercase tracking-wide text-zinc-500">
        {label}
      </p>
    </div>
  );
}

export default function AdminPage() {
  const { user, session, loading } = useAuth();
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("checking");
  const [tab, setTab] = useState<Tab>("queue");
  const [ads, setAds] = useState<AdminAd[]>([]);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [reports, setReports] = useState<ReportRow[]>([]);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<AdStatusFilter>("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);

  const load = useCallback(async (): Promise<"ok" | "setup9"> => {
    const [adsRes, statsRes, repsRes] = await Promise.all([
      supabase.rpc("admin_ads"),
      supabase.rpc("admin_stats"),
      supabase
        .from("reports")
        .select("*, listing:listings(id, title, status)")
        .order("created_at", { ascending: false })
        .limit(200),
    ]);

    if (
      adsRes.error &&
      /does not exist|could not find the function/i.test(adsRes.error.message)
    ) {
      return "setup9";
    }

    setAds(Array.isArray(adsRes.data) ? (adsRes.data as AdminAd[]) : []);
    setStats((statsRes.data as AdminStats | null) ?? null);
    setReports((repsRes.data as ReportRow[] | null) ?? []);
    return "ok";
  }, []);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    (async () => {
      const { data, error } = await supabase.rpc("is_admin");
      if (cancelled) return;
      if (error) {
        setPhase("setup");
        return;
      }
      if (!data) {
        setPhase("denied");
        return;
      }
      const result = await load();
      if (!cancelled && result === "ok") setPhase("ready");
    })();

    return () => {
      cancelled = true;
    };
  }, [user, load]);

  /** Shared status change used by queue decisions and the ad manager. */
  async function setStatus(
    id: string,
    next: "active" | "removed",
    message: string,
  ) {
    setBusyId(id);
    setNotice(null);
    const { error } = await supabase
      .from("listings")
      .update({ status: next })
      .eq("id", id);
    setBusyId(null);
    if (error) {
      setNotice(`Error: ${error.message}`);
      return;
    }
    setNotice(message);
    await load();
  }

  function decide(id: string, next: "active" | "removed") {
    return setStatus(
      id,
      next,
      next === "active"
        ? "✅ Approved — the ad is live now."
        : "Rejected — the ad is hidden. The owner can edit it to resubmit.",
    );
  }

  async function resolveReport(id: string, next: "reviewed" | "dismissed") {
    setBusyId(id);
    setNotice(null);
    const { error } = await supabase
      .from("reports")
      .update({ status: next })
      .eq("id", id);
    setBusyId(null);
    if (error) {
      setNotice(`Error: ${error.message}`);
      return;
    }
    setNotice(next === "reviewed" ? "Report marked reviewed." : "Report dismissed.");
    await load();
  }

  async function hideAd(report: ReportRow) {
    if (!report.listing_id) return;
    if (!confirm("Hide this ad from the public?")) return;
    await setStatus(report.listing_id, "removed", "Ad hidden from the public.");
  }

  async function deleteAd(ad: AdminAd) {
    if (!confirm(`Permanently delete "${ad.title}"? This cannot be undone.`)) {
      return;
    }
    setBusyId(ad.id);
    setNotice(null);
    const { error } = await supabase.from("listings").delete().eq("id", ad.id);
    setBusyId(null);
    if (error) {
      setNotice(`Error: ${error.message}`);
      return;
    }
    setNotice(`Deleted "${ad.title}" permanently.`);
    await load();
  }

  if (loading || !user) {
    return (
      <div className="flex flex-1 items-center justify-center py-24 text-sm text-zinc-500">
        Loading…
      </div>
    );
  }

  if (phase === "checking") {
    return (
      <div className="flex flex-1 items-center justify-center py-24 text-sm text-zinc-500">
        Checking access…
      </div>
    );
  }

  if (phase === "setup") {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-10">
        <h1 className="text-2xl font-bold">Admin</h1>
        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          Moderation isn&apos;t set up yet. Run{" "}
          <code className="rounded bg-amber-100 px-1">
            RUN-THIS-IN-SUPABASE.sql
          </code>{" "}
          in the Supabase SQL Editor, then reload this page.
        </div>
        <Link
          href="/"
          className="mt-4 inline-block text-sm font-medium text-emerald-700"
        >
          ← Back home
        </Link>
      </div>
    );
  }

  if (phase === "setup9") {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-10">
        <h1 className="text-2xl font-bold">Admin</h1>
        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          The ad manager isn&apos;t set up yet. Run{" "}
          <code className="rounded bg-amber-100 px-1">
            RUN-THIS-IN-SUPABASE-2.sql
          </code>{" "}
          in the Supabase SQL Editor, then reload this page.
        </div>
        <Link
          href="/"
          className="mt-4 inline-block text-sm font-medium text-emerald-700"
        >
          ← Back home
        </Link>
      </div>
    );
  }

  if (phase === "denied") {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-10">
        <h1 className="text-2xl font-bold">Admin</h1>
        <div className="mt-4 rounded-lg border border-zinc-200 bg-zinc-50 p-4 text-sm text-zinc-700">
          You don&apos;t have access to this page. Add your account to the{" "}
          <code className="rounded bg-zinc-200 px-1">admin_users</code> table
          (see the admin snippet at the bottom of{" "}
          <code className="rounded bg-zinc-200 px-1">
            RUN-THIS-IN-SUPABASE.sql
          </code>
          ), then reload.
        </div>
        <Link
          href="/"
          className="mt-4 inline-block text-sm font-medium text-emerald-700"
        >
          ← Back home
        </Link>
      </div>
    );
  }

  const pending = ads
    .filter((a) => a.status === "pending")
    .slice()
    .sort((a, b) => a.created_at.localeCompare(b.created_at)); // oldest first
  const openReports = reports.filter((r) => r.status === "open").length;

  const q = query.trim().toLowerCase();
  const visibleAds = ads.filter((a) => {
    if (statusFilter !== "all" && a.status !== statusFilter) return false;
    if (!q) return true;
    return (
      a.title.toLowerCase().includes(q) ||
      (a.owner_email ?? "").toLowerCase().includes(q) ||
      (a.owner_name ?? "").toLowerCase().includes(q) ||
      (a.location ?? "").toLowerCase().includes(q)
    );
  });

  const TABS: { id: Tab; label: string }[] = [
    { id: "queue", label: `Queue (${pending.length})` },
    { id: "all", label: "All ads" },
    { id: "reports", label: `Reports (${openReports} open)` },
  ];

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-10">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Admin</h1>
        <button
          onClick={() => {
            setNotice(null);
            load();
          }}
          className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:border-emerald-600"
        >
          ↻ Refresh
        </button>
      </div>

      {notice && (
        <div className="mt-4 rounded-lg border border-zinc-200 bg-zinc-100 p-3 text-sm text-zinc-700">
          {notice}
        </div>
      )}

      {stats && (
        <div className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-6">
          <Stat label="Ads" value={stats.ads_total} />
          <Stat label="Live" value={stats.ads_active} />
          <Stat label="In review" value={stats.ads_pending} />
          <Stat label="Hidden" value={stats.ads_removed} />
          <Stat label="Users" value={stats.users} />
          <Stat label="Reports" value={stats.reports_open} />
        </div>
      )}

      {/* Tabs */}
      <div className="mt-6 flex gap-1 border-b border-zinc-200">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${
              tab === t.id
                ? "border-emerald-600 text-emerald-700"
                : "border-transparent text-zinc-500 hover:text-zinc-800"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* ---------------------------------------------------- Queue tab */}
      {tab === "queue" && (
        <>
          {pending.length === 0 && (
            <div className="mt-4 rounded-lg border border-dashed border-zinc-300 bg-white p-8 text-center text-sm text-zinc-500">
              🎉 Nothing waiting — you&apos;re all caught up.
            </div>
          )}

          <ul className="mt-4 flex flex-col gap-3">
            {pending.map((ad) => {
              const cover = listingCoverImage(ad);
              return (
                <li
                  key={ad.id}
                  className="flex gap-4 rounded-xl border border-zinc-200 bg-white p-3 shadow-sm"
                >
                  <div className="h-20 w-20 shrink-0 overflow-hidden rounded-lg bg-zinc-100 flex items-center justify-center">
                    {cover ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={cover}
                        alt=""
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span className="text-2xl">🏷️</span>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/listings/${ad.id}`}
                        className="truncate text-sm font-medium hover:text-emerald-700"
                      >
                        {ad.title}
                      </Link>
                      <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700">
                        In review
                      </span>
                    </div>
                    <p className="mt-0.5 text-sm font-semibold text-emerald-700">
                      {formatPrice(ad.price)}
                    </p>
                    <p className="text-xs text-zinc-500">
                      {ad.category}
                      {ad.location ? ` · ${ad.location}` : ""} ·{" "}
                      {timeAgo(ad.created_at)}
                    </p>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      by {ad.owner_name || "unknown"} ({ad.owner_email || "no email"})
                    </p>
                    {ad.description && (
                      <p className="mt-1 line-clamp-2 text-xs text-zinc-600">
                        {ad.description}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-col gap-1.5 justify-center">
                    <button
                      onClick={() => decide(ad.id, "active")}
                      disabled={busyId === ad.id}
                      className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      {busyId === ad.id ? "…" : "Approve"}
                    </button>
                    <button
                      onClick={() => decide(ad.id, "removed")}
                      disabled={busyId === ad.id}
                      className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
                    >
                      Reject
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {/* ---------------------------------------------------- All ads tab */}
      {tab === "all" && (
        <>
          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search title, owner or city…"
              className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none sm:w-72"
            />
            <div className="flex flex-wrap gap-1.5">
              {STATUS_FILTERS.map((f) => (
                <button
                  key={f.id}
                  onClick={() => setStatusFilter(f.id)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium ${
                    statusFilter === f.id
                      ? "border-emerald-600 bg-emerald-50 text-emerald-700"
                      : "border-zinc-300 text-zinc-600 hover:border-zinc-400"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <p className="mt-3 text-xs text-zinc-500">
            Showing {visibleAds.length} of {ads.length} ads
          </p>

          {visibleAds.length === 0 && (
            <div className="mt-3 rounded-lg border border-dashed border-zinc-300 bg-white p-8 text-center text-sm text-zinc-500">
              No ads match.
            </div>
          )}

          <ul className="mt-3 flex flex-col gap-3">
            {visibleAds.map((ad) => {
              const cover = listingCoverImage(ad);
              return (
                <li
                  key={ad.id}
                  className="flex gap-4 rounded-xl border border-zinc-200 bg-white p-3 shadow-sm"
                >
                  <div className="h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-zinc-100 flex items-center justify-center">
                    {cover ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={cover}
                        alt=""
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span className="text-xl">🏷️</span>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/listings/${ad.id}`}
                        className="truncate text-sm font-medium hover:text-emerald-700"
                      >
                        {ad.title}
                      </Link>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          AD_BADGE[ad.status] ?? "bg-zinc-200 text-zinc-700"
                        }`}
                      >
                        {AD_LABEL[ad.status] ?? ad.status}
                      </span>
                    </div>
                    <p className="mt-0.5 text-sm font-semibold text-emerald-700">
                      {formatPrice(ad.price)}
                    </p>
                    <p className="text-xs text-zinc-500">
                      {ad.category}
                      {ad.location ? ` · ${ad.location}` : ""} ·{" "}
                      {timeAgo(ad.created_at)}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-zinc-400">
                      {ad.owner_name || "unknown"} · {ad.owner_email || "no email"}
                    </p>
                  </div>

                  <div className="flex flex-wrap content-center justify-end gap-1.5">
                    {ad.status === "pending" && (
                      <>
                        <button
                          onClick={() => decide(ad.id, "active")}
                          disabled={busyId === ad.id}
                          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          {busyId === ad.id ? "…" : "Approve"}
                        </button>
                        <button
                          onClick={() => decide(ad.id, "removed")}
                          disabled={busyId === ad.id}
                          className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
                        >
                          Reject
                        </button>
                      </>
                    )}
                    {ad.status !== "pending" && ad.status !== "removed" && (
                      <button
                        onClick={() =>
                          setStatus(ad.id, "removed", "Ad hidden from the public.")
                        }
                        disabled={busyId === ad.id}
                        className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
                      >
                        Hide
                      </button>
                    )}
                    {(ad.status === "removed" || ad.status === "sold") && (
                      <button
                        onClick={() =>
                          setStatus(ad.id, "active", "Ad is live again.")
                        }
                        disabled={busyId === ad.id}
                        className="rounded-lg border border-emerald-200 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
                      >
                        Restore
                      </button>
                    )}
                    <button
                      onClick={() => deleteAd(ad)}
                      disabled={busyId === ad.id}
                      className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                    >
                      Delete
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {/* -------------------------------------------------- Reports tab */}
      {tab === "reports" && (
        <>
          {reports.length === 0 && (
            <div className="mt-4 rounded-lg border border-dashed border-zinc-300 bg-white p-8 text-center text-sm text-zinc-500">
              No reports yet.
            </div>
          )}

          <ul className="mt-4 flex flex-col gap-3">
            {reports.map((r) => (
              <li
                key={r.id}
                className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold">{r.reason}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      REPORT_BADGE[r.status] ?? "bg-zinc-200 text-zinc-700"
                    }`}
                  >
                    {r.status}
                  </span>
                </div>
                {r.details && (
                  <p className="mt-1 text-sm text-zinc-600">{r.details}</p>
                )}
                <p className="mt-2 text-xs text-zinc-500">
                  {r.listing ? (
                    <>
                      Ad:{" "}
                      <Link
                        href={`/listings/${r.listing.id}`}
                        className="font-medium text-emerald-700 hover:underline"
                      >
                        {r.listing.title}
                      </Link>
                      {r.listing.status === "removed" && " (hidden)"}
                      {r.listing.status === "pending" && " (in review)"}
                    </>
                  ) : (
                    "Report about a user (no ad linked)"
                  )}
                  {" · "}
                  {timeAgo(r.created_at)}
                </p>
                {r.status === "open" && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      onClick={() => resolveReport(r.id, "reviewed")}
                      disabled={busyId === r.id}
                      className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium hover:border-emerald-600 disabled:opacity-50"
                    >
                      Mark reviewed
                    </button>
                    <button
                      onClick={() => resolveReport(r.id, "dismissed")}
                      disabled={busyId === r.id}
                      className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium hover:border-zinc-400 disabled:opacity-50"
                    >
                      Dismiss
                    </button>
                    {r.listing_id && r.listing?.status !== "removed" && (
                      <button
                        onClick={() => hideAd(r)}
                        disabled={busyId === r.id}
                        className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
                      >
                        Hide ad
                      </button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
