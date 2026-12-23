"use client";

// All ads: search and filter every advertisement, then approve, reject,
// hide, restore or delete. Status changes are audit-logged by the database;
// permanent deletes are logged too (as listing.delete).
import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/AdminShell";
import {
  AdRow,
  ApproveButton,
  DangerButton,
  EmptyCard,
  GhostButton,
  NoPermissionCard,
  NoticeBar,
  PageHeader,
  SetupCard,
} from "@/components/admin/bits";
import {
  can,
  loadAdminData,
  STATUS_FILTERS,
  type AdStatusFilter,
  type AdminAd,
} from "@/lib/admin";
import { supabase } from "@/lib/supabase";

export default function AdminAdsPage() {
  const { me } = useAdmin();
  const [ads, setAds] = useState<AdminAd[]>([]);
  const [setup9, setSetup9] = useState(false);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<AdStatusFilter>("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await loadAdminData();
    if (result === "setup9") {
      setSetup9(true);
      return;
    }
    setAds(result.ads);
  }, []);

  useEffect(() => {
    (async () => {
      await load();
    })();
  }, [load]);

  /** Shared status change used by approve/reject/hide/restore. */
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

  if (!can(me, "ads.view")) {
    return (
      <div>
        <PageHeader title="All ads" />
        <NoPermissionCard what="the ad manager" />
      </div>
    );
  }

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

  const canApprove = can(me, "ads.approve");
  const canReject = can(me, "ads.reject");
  const canDelete = can(me, "ads.delete");

  return (
    <div>
      <PageHeader title="All ads">
        <button
          onClick={load}
          className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:border-emerald-600"
        >
          ↻ Refresh
        </button>
      </PageHeader>

      <NoticeBar text={notice} />
      {setup9 && <SetupCard file="RUN-THIS-IN-SUPABASE-2.sql" />}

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

      {visibleAds.length === 0 && !setup9 && <EmptyCard>No ads match.</EmptyCard>}

      <ul className="mt-3 flex flex-col gap-3">
        {visibleAds.map((ad) => (
          <AdRow key={ad.id} ad={ad} busy={busyId === ad.id}>
            <div className="flex flex-wrap content-center justify-end gap-1.5">
              {ad.status === "pending" && canApprove && (
                <ApproveButton
                  busy={busyId === ad.id}
                  onClick={() =>
                    setStatus(ad.id, "active", "✅ Approved — the ad is live now.")
                  }
                />
              )}
              {ad.status === "pending" && canReject && (
                <DangerButton
                  busy={busyId === ad.id}
                  onClick={() =>
                    setStatus(
                      ad.id,
                      "removed",
                      "Rejected — the ad is hidden. The owner can edit it to resubmit.",
                    )
                  }
                >
                  Reject
                </DangerButton>
              )}
              {canApprove && ad.status !== "pending" && ad.status !== "removed" && (
                <DangerButton
                  busy={busyId === ad.id}
                  onClick={() =>
                    setStatus(ad.id, "removed", "Ad hidden from the public.")
                  }
                >
                  Hide
                </DangerButton>
              )}
              {canApprove && (ad.status === "removed" || ad.status === "sold") && (
                <GhostButton
                  busy={busyId === ad.id}
                  onClick={() => setStatus(ad.id, "active", "Ad is live again.")}
                >
                  Restore
                </GhostButton>
              )}
              {canDelete && (
                <button
                  onClick={() => deleteAd(ad)}
                  disabled={busyId === ad.id}
                  className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  Delete
                </button>
              )}
            </div>
          </AdRow>
        ))}
      </ul>
    </div>
  );
}
