"use client";

// Small shared pieces for the admin pages.
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import {
  formatPrice,
  listingCoverImage,
  timeAgo,
} from "@/lib/listings";
import { AD_BADGE, AD_LABEL, isMissingFn, type AdminAd } from "@/lib/admin";
import { supabase } from "@/lib/supabase";

export function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="card p-3 text-center">
      <p className="text-xl font-bold text-zinc-900">{value}</p>
      <p className="mt-0.5 text-[11px] font-medium uppercase tracking-wide text-zinc-500">
        {label}
      </p>
    </div>
  );
}

export function PageHeader({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h1 className="text-2xl font-bold">{title}</h1>
      {children}
    </div>
  );
}

export function NoticeBar({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <div className="mt-4 rounded-lg border border-zinc-200 bg-zinc-100 p-3 text-sm text-zinc-700">
      {text}
    </div>
  );
}

/** Amber card shown when a required SQL migration hasn't been run yet. */
export function SetupCard({ file }: { file: string }) {
  return (
    <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
      This part isn&apos;t set up yet. Run{" "}
      <code className="rounded bg-amber-100 px-1">{file}</code> in the Supabase
      SQL Editor, then reload this page.
    </div>
  );
}

/** Grey card shown when the signed-in staff member lacks a permission. */
export function NoPermissionCard({ what }: { what: string }) {
  return (
    <div className="mt-4 rounded-lg border border-zinc-200 bg-zinc-50 p-4 text-sm text-zinc-700">
      Your role doesn&apos;t include {what}. The owner can grant it under{" "}
      <strong>Staff &amp; roles</strong>.
    </div>
  );
}

export function EmptyCard({ children }: { children: ReactNode }) {
  return (
    <div className="mt-4 rounded-lg border border-dashed border-zinc-300 bg-white p-8 text-center text-sm text-zinc-500">
      {children}
    </div>
  );
}

/**
 * One ad row: image + details on the left, action buttons on the right.
 * Used by the moderation queue and the ad manager.
 * `badges` (optional) is rendered under the title — the moderation queue
 * uses it to explain *why* an ad is waiting (Phase 4 queue reasons).
 */
export function AdRow({
  ad,
  busy,
  badges,
  children,
}: {
  ad: AdminAd;
  busy: boolean;
  badges?: ReactNode;
  children: ReactNode;
}) {
  const cover = listingCoverImage(ad);
  return (
    <li className="card flex gap-4 p-3">
      <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-zinc-100">
        {cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={cover} alt="" className="h-full w-full object-cover" />
        ) : (
          <span className="text-2xl">🏷️</span>
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/listings/${ad.id}`}
            className="truncate text-sm font-medium hover:text-brand-dark"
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
        {badges && (
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {badges}
          </div>
        )}
        <p className="mt-0.5 text-sm font-semibold text-brand-dark">
          {formatPrice(ad.price)}
        </p>
        <p className="text-xs text-zinc-500">
          {ad.category}
          {ad.location ? ` · ${ad.location}` : ""} · {timeAgo(ad.created_at)}
        </p>
        <p className="mt-0.5 truncate text-xs text-zinc-400">
          by {ad.owner_name || "unknown"} ({ad.owner_email || "no email"})
        </p>
        {ad.description && (
          <p className="mt-1 line-clamp-2 text-xs text-zinc-600">
            {ad.description}
          </p>
        )}
      </div>

      <div
        className={`flex shrink-0 flex-col justify-center gap-1.5 ${
          busy ? "opacity-50" : ""
        }`}
      >
        {children}
      </div>
    </li>
  );
}

export function ApproveButton({
  busy,
  onClick,
}: {
  busy: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      disabled={busy}
      className="rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-dark disabled:opacity-50"
    >
      {busy ? "…" : "Approve"}
    </button>
  );
}

export function DangerButton({
  busy,
  onClick,
  children,
}: {
  busy: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      disabled={busy}
      className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
    >
      {children}
    </button>
  );
}

export function GhostButton({
  busy,
  onClick,
  children,
}: {
  busy: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      disabled={busy}
      className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium hover:border-brand disabled:opacity-50"
    >
      {children}
    </button>
  );
}

/** Why an ad is waiting in the queue (admin_queue_reasons — Phase 4). */
export type QueueReason = {
  flags?: string[];
  trusted?: boolean;
  approved_ads?: number;
  account_days?: number;
  seller?: string;
};

export const RISK_FLAG_LABEL: Record<string, string> = {
  new_account: "New seller",
  rejected_ad: "Has rejected ad",
  open_report: "Open report",
};

/** One "why it's waiting" pill under a queued ad's title. */
export function RiskBadge({ flag }: { flag: string }) {
  return (
    <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
      {RISK_FLAG_LABEL[flag] ?? flag}
    </span>
  );
}

/**
 * Phase 4 kill switch + thresholds, backed by the single-row moderation_settings
 * table through the permission-checked, audit-logged
 * admin_get/set_moderation_settings RPCs. Render only for staff with
 * settings.manage; shows a SetupCard until RUN-THIS-IN-SUPABASE-6.sql runs.
 */
export function SmartModerationCard() {
  const [missing, setMissing] = useState(false);
  const [draft, setDraft] = useState({
    auto_publish: true,
    min_account_days: "7",
    min_approved_ads: "1",
  });
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    const { data, error } = await supabase.rpc("admin_get_moderation_settings");
    if (isMissingFn(error)) {
      setMissing(true);
      return;
    }
    if (error) {
      setMsg(`Error: ${error.message}`);
      return;
    }
    if (data) {
      setDraft({
        auto_publish: !!data.auto_publish,
        min_account_days: String(data.min_account_days ?? 7),
        min_approved_ads: String(data.min_approved_ads ?? 1),
      });
      setMsg(null);
    }
  };

  useEffect(() => {
    (async () => {
      await load();
    })();
  }, []);

  async function save() {
    setSaving(true);
    setMsg(null);
    const { error } = await supabase.rpc("admin_set_moderation_settings", {
      p_auto_publish: draft.auto_publish,
      p_min_account_days: Math.max(0, Number(draft.min_account_days) || 0),
      p_min_approved_ads: Math.max(0, Number(draft.min_approved_ads) || 0),
    });
    setSaving(false);
    if (error) {
      setMsg(`Error: ${error.message}`);
      return;
    }
    setMsg("✅ Saved — recorded in the audit log.");
    await load();
  }

  return (
    <section className="card mt-4 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-bold">Smart moderation</h2>
          <p className="mt-0.5 max-w-xl text-xs leading-relaxed text-zinc-500">
            Trusted sellers (old enough, enough approved ads, no rejected ads or
            open reports) publish instantly — everyone else queues. Switch this
            off to queue every ad for review.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="text-xs font-semibold text-zinc-600">
            {draft.auto_publish ? "On" : "Off"}
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={draft.auto_publish}
            aria-label="Auto-publish for trusted sellers"
            onClick={() => {
              setDraft((d) => ({ ...d, auto_publish: !d.auto_publish }));
              setMsg(null);
            }}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
              draft.auto_publish ? "bg-brand" : "bg-zinc-300"
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                draft.auto_publish ? "translate-x-[22px]" : "translate-x-0.5"
              }`}
            />
          </button>
        </div>
      </div>

      {missing ? (
        <SetupCard file="RUN-THIS-IN-SUPABASE-6.sql" />
      ) : (
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="text-xs font-medium text-zinc-600">
            Min account age (days)
            <input
              type="number"
              min={0}
              value={draft.min_account_days}
              onChange={(e) =>
                setDraft((d) => ({ ...d, min_account_days: e.target.value }))
              }
              className="field mt-1 w-28"
            />
          </label>
          <label className="text-xs font-medium text-zinc-600">
            Min approved ads
            <input
              type="number"
              min={0}
              value={draft.min_approved_ads}
              onChange={(e) =>
                setDraft((d) => ({ ...d, min_approved_ads: e.target.value }))
              }
              className="field mt-1 w-28"
            />
          </label>
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="btn btn-primary px-4 py-2 text-xs"
          >
            {saving ? "Saving…" : "Save"}
          </button>
          {msg && <p className="pb-1 text-xs text-zinc-500">{msg}</p>}
        </div>
      )}
    </section>
  );
}
