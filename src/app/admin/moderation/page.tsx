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
  QueueReason,
  RiskBadge,
  SetupCard,
  SmartModerationCard,
} from "@/components/admin/bits";
import {
  can,
  isMissingFn,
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
  // Phase 4: why each ad is waiting (admin_queue_reasons). Optional — the
  // queue still works without it, badges are just absent until migration 6.
  const [reasons, setReasons] = useState<Record<string, QueueReason>>({});

  const load = useCallback(async () => {
    const result = await loadAdminData();
    if (result === "setup9") {
      setSetup9(true);
      return;
    }
    setAds(result.ads);

    const { data, error } = await supabase.rpc("admin_queue_reasons");
    if (!error && data && typeof data === "object") {
      setReasons(data as Record<string, QueueReason>);
    } else if (isMissingFn(error)) {
      setReasons({});
    }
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
          className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:border-brand"
        >
          ↻ Refresh
        </button>
      </PageHeader>
      <p className="mt-1 text-sm text-zinc-500">
        {pending.length} ad{pending.length === 1 ? "" : "s"} waiting for review.
      </p>

      <NoticeBar text={notice} />
      {setup9 && <SetupCard file="RUN-THIS-IN-SUPABASE-2.sql" />}

      {can(me, "settings.manage") && <SmartModerationCard />}

      {pending.length === 0 && !setup9 && (
        <EmptyCard>🎉 Nothing waiting — you&apos;re all caught up.</EmptyCard>
      )}

      <ul className="mt-4 flex flex-col gap-3">
        {pending.map((ad) => (
          <AdRow
            key={ad.id}
            ad={ad}
            busy={busyId === ad.id}
            badges={<QueueBadges reason={reasons[ad.id]} />}
          >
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
              className="text-center text-[11px] font-medium text-zinc-400 hover:text-brand-dark"
            >
              View ad
            </Link>
          </AdRow>
        ))}
      </ul>
    </div>
  );
}

/** Why this ad is waiting: risk pills + a one-line trust summary. */
function QueueBadges({ reason }: { reason?: QueueReason }) {
  if (!reason) return null;
  const flags = Array.isArray(reason.flags) ? reason.flags : [];
  return (
    <>
      {flags.map((f) => (
        <RiskBadge key={f} flag={f} />
      ))}
      {reason.trusted && flags.length === 0 && (
        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
          Trusted seller
        </span>
      )}
      <span className="text-[10px] font-medium text-zinc-400">
        {reason.account_days ?? 0}d member · {reason.approved_ads ?? 0} approved
      </span>
    </>
  );
}
