"use client";

// Reports & complaints: everything users have flagged. Decisions are
// recorded in the audit log; hiding an ad is logged by the database too.
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/AdminShell";
import {
  DangerButton,
  EmptyCard,
  GhostButton,
  NoPermissionCard,
  NoticeBar,
  PageHeader,
} from "@/components/admin/bits";
import {
  can,
  loadAdminData,
  logAction,
  REPORT_BADGE,
  type ReportRow,
} from "@/lib/admin";
import { supabase } from "@/lib/supabase";
import { timeAgo } from "@/lib/listings";

export default function ReportsPage() {
  const { me } = useAdmin();
  const [reports, setReports] = useState<ReportRow[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await loadAdminData();
    if (result === "setup9") {
      setReports([]);
      return;
    }
    setReports(result.reports);
  }, []);

  useEffect(() => {
    (async () => {
      await load();
    })();
  }, [load]);

  const openCount = reports.filter((r) => r.status === "open").length;

  async function resolveReport(id: string, next: "reviewed" | "dismissed") {
    setBusyId(id);
    setNotice(null);
    const { error } = await supabase
      .from("reports")
      .update({ status: next })
      .eq("id", id);
    if (!error) {
      await logAction(
        next === "reviewed" ? "report.review" : "report.dismiss",
        "report",
        id,
        { status: next },
      );
    }
    setBusyId(null);
    if (error) {
      setNotice(`Error: ${error.message}`);
      return;
    }
    setNotice(
      next === "reviewed" ? "Report marked reviewed." : "Report dismissed.",
    );
    await load();
  }

  async function hideAd(report: ReportRow) {
    if (!report.listing_id) return;
    if (!confirm("Hide this ad from the public?")) return;
    setBusyId(report.listing_id);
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
    setNotice("Ad hidden from the public.");
    await load();
  }

  if (!can(me, "reports.view")) {
    return (
      <div>
        <PageHeader title="Reports & complaints" />
        <NoPermissionCard what="reports" />
      </div>
    );
  }

  const canResolve = can(me, "reports.resolve");
  // Hiding an ad maps to status → removed, which the database gates
  // behind ads.reject (see 0011_user_admin.sql).
  const canHide = can(me, "ads.reject");

  return (
    <div>
      <PageHeader title="Reports & complaints">
        <button
          onClick={load}
          className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:border-emerald-600"
        >
          ↻ Refresh
        </button>
      </PageHeader>
      <p className="mt-1 text-sm text-zinc-500">
        {openCount} open report{openCount === 1 ? "" : "s"}.
      </p>

      <NoticeBar text={notice} />

      {reports.length === 0 && (
        <EmptyCard>No reports yet.</EmptyCard>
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
                {canResolve && (
                  <GhostButton
                    busy={busyId === r.id}
                    onClick={() => resolveReport(r.id, "reviewed")}
                  >
                    Mark reviewed
                  </GhostButton>
                )}
                {canResolve && (
                  <GhostButton
                    busy={busyId === r.id}
                    onClick={() => resolveReport(r.id, "dismissed")}
                  >
                    Dismiss
                  </GhostButton>
                )}
                {canHide && r.listing_id && r.listing?.status !== "removed" && (
                  <DangerButton
                    busy={busyId === r.id}
                    onClick={() => hideAd(r)}
                  >
                    Hide ad
                  </DangerButton>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
