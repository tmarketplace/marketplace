"use client";

// Small shared pieces for the admin pages.
import Link from "next/link";
import type { ReactNode } from "react";
import {
  formatPrice,
  listingCoverImage,
  timeAgo,
} from "@/lib/listings";
import { AD_BADGE, AD_LABEL, type AdminAd } from "@/lib/admin";

export function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-3 text-center shadow-sm">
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
 */
export function AdRow({
  ad,
  busy,
  children,
}: {
  ad: AdminAd;
  busy: boolean;
  children: ReactNode;
}) {
  const cover = listingCoverImage(ad);
  return (
    <li className="flex gap-4 rounded-xl border border-zinc-200 bg-white p-3 shadow-sm">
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
      className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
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
      className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium hover:border-emerald-600 disabled:opacity-50"
    >
      {children}
    </button>
  );
}
