"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import {
  formatPrice,
  listingCoverImage,
  timeAgo,
  type Listing,
} from "@/lib/listings";

type ReportRow = {
  id: string;
  listing_id: string | null;
  reason: string;
  details: string | null;
  status: string;
  created_at: string;
  listing: { id: string; title: string; status: string } | null;
};

type Phase = "checking" | "setup" | "denied" | "ready";

const REPORT_BADGE: Record<string, string> = {
  open: "border border-amber-200 bg-amber-50 text-amber-700",
  reviewed: "border border-emerald-200 bg-emerald-50 text-emerald-700",
  dismissed: "bg-zinc-200 text-zinc-700",
};

export default function AdminPage() {
  const { user, session, loading } = useAuth();
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("checking");
  const [pending, setPending] = useState<Listing[]>([]);
  const [reports, setReports] = useState<ReportRow[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);

  const load = useCallback(async () => {
    const [ads, reps] = await Promise.all([
      supabase
        .from("listings")
        .select("*")
        .eq("status", "pending")
        .order("created_at", { ascending: true }),
      supabase
        .from("reports")
        .select("*, listing:listings(id, title, status)")
        .order("created_at", { ascending: false })
        .limit(200),
    ]);
    setPending((ads.data as Listing[] | null) ?? []);
    setReports((reps.data as ReportRow[] | null) ?? []);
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
      await load();
      if (!cancelled) setPhase("ready");
    })();

    return () => {
      cancelled = true;
    };
  }, [user, load]);

  async function decide(id: string, next: "active" | "removed") {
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
    // Email the ad's owner (fire-and-forget; /api/notify checks admin rights).
    if (session?.access_token) {
      fetch("/api/notify", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          event: next === "active" ? "listing_approved" : "listing_rejected",
          listing_id: id,
        }),
      }).catch(() => {});
    }
    setPending((prev) => prev.filter((l) => l.id !== id));
    setNotice(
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
    setReports((prev) =>
      prev.map((r) => (r.id === id ? { ...r, status: next } : r)),
    );
  }

  async function hideAd(report: ReportRow) {
    if (!report.listing_id) return;
    if (!confirm("Hide this ad from the public?")) return;
    setBusyId(report.id);
    setNotice(null);
    const { error } = await supabase
      .from("listings")
      .update({ status: "removed" })
      .eq("id", report.listing_id);
    setBusyId(null);
    if (error) {
      setNotice(`Error: ${error.message}`);
      return;
    }
    setReports((prev) =>
      prev.map((r) =>
        r.id === report.id && r.listing
          ? { ...r, listing: { ...r.listing, status: "removed" } }
          : r,
      ),
    );
    setNotice("Ad hidden from the public.");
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
        <h1 className="text-2xl font-bold">Moderation</h1>
        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          Moderation isn&apos;t set up yet. Run{" "}
          <code className="rounded bg-amber-100 px-1">
            0007_moderation.sql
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
        <h1 className="text-2xl font-bold">Moderation</h1>
        <div className="mt-4 rounded-lg border border-zinc-200 bg-zinc-50 p-4 text-sm text-zinc-700">
          You don&apos;t have access to this page. Add your account to the{" "}
          <code className="rounded bg-zinc-200 px-1">admin_users</code> table
          (see step 6 of{" "}
          <code className="rounded bg-zinc-200 px-1">
            0007_moderation.sql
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

  const openReports = reports.filter((r) => r.status === "open").length;

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Moderation</h1>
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

      <h2 className="mt-8 text-lg font-semibold">
        Ads awaiting review ({pending.length})
      </h2>

      {pending.length === 0 && (
        <div className="mt-3 rounded-lg border border-dashed border-zinc-300 bg-white p-8 text-center text-sm text-zinc-500">
          🎉 Nothing waiting — you&apos;re all caught up.
        </div>
      )}

      <ul className="mt-3 flex flex-col gap-3">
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

      <h2 className="mt-10 text-lg font-semibold">
        Reports ({openReports} open)
      </h2>

      {reports.length === 0 && (
        <div className="mt-3 rounded-lg border border-dashed border-zinc-300 bg-white p-8 text-center text-sm text-zinc-500">
          No reports yet.
        </div>
      )}

      <ul className="mt-3 flex flex-col gap-3">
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
    </div>
  );
}
