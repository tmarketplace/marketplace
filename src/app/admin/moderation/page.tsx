"use client";

// Moderation queue: ads waiting for review, oldest first.
// Approve/reject change the status directly — a database trigger records
// the action in the audit log automatically.
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/AdminShell";
import {
  AdRow,
  ApproveButton,
  DangerButton,
  EmptyCard,
  NoPermissionCard,
  NoticeBar,
  PageHeader,
  SetupCard,
} from "@/components/admin/bits";
import {
  can,
  loadAdminData,
  type AdminAd,
} from "@/lib/admin";
import { supabase } from "@/lib/supabase";

export default function ModerationPage() {
  const { me } = useAdmin();
  const [ads, setAds] = useState<AdminAd[]>([]);
  const [setup9, setSetup9] = useState(false);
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

  const pending = ads
    .filter((a) => a.status === "pending")
    .slice()
    .sort((a, b) => a.created_at.localeCompare(b.created_at)); // oldest first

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
    setNotice(
      next === "active"
        ? "✅ Approved — the ad is live now."
        : "Rejected — the ad is hidden. The owner can edit it to resubmit.",
    );
    await load();
  }

  if (!can(me, "ads.approve")) {
    return (
      <div>
        <PageHeader title="Moderation queue" />
        <NoPermissionCard what="ad approval" />
      </div>
    );
  }

  return (
    <div>
      <PageHeader title="Moderation queue">
        <button
          onClick={load}
          className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:border-emerald-600"
        >
          ↻ Refresh
        </button>
      </PageHeader>
      <p className="mt-1 text-sm text-zinc-500">
        {pending.length} ad{pending.length === 1 ? "" : "s"} waiting for review.
      </p>

      <NoticeBar text={notice} />
      {setup9 && <SetupCard file="RUN-THIS-IN-SUPABASE-2.sql" />}

      {pending.length === 0 && !setup9 && (
        <EmptyCard>🎉 Nothing waiting — you&apos;re all caught up.</EmptyCard>
      )}

      <ul className="mt-4 flex flex-col gap-3">
        {pending.map((ad) => (
          <AdRow key={ad.id} ad={ad} busy={busyId === ad.id}>
            {can(me, "ads.approve") && (
              <ApproveButton
                busy={busyId === ad.id}
                onClick={() => decide(ad.id, "active")}
              />
            )}
            {can(me, "ads.reject") && (
              <DangerButton
                busy={busyId === ad.id}
                onClick={() => decide(ad.id, "removed")}
              >
                Reject
              </DangerButton>
            )}
            <Link
              href={`/listings/${ad.id}`}
              className="text-center text-[11px] font-medium text-zinc-400 hover:text-emerald-700"
            >
              View ad
            </Link>
          </AdRow>
        ))}
      </ul>
    </div>
  );
}
