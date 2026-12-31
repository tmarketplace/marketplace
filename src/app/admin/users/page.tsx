"use client";

// Users: search every account, inspect their ads and reports, then
// suspend, ban, restore or verify. Every action is enforced and audited
// in the database (users.suspend / users.verify permissions), so a
// suspended account is locked out even if the UI is bypassed.
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAdmin } from "@/components/admin/AdminShell";
import { useAuth } from "@/lib/auth";
import {
  DangerButton,
  EmptyCard,
  GhostButton,
  NoPermissionCard,
  NoticeBar,
  PageHeader,
  SetupCard,
} from "@/components/admin/bits";
import {
  AD_BADGE,
  AD_LABEL,
  can,
  isMissingFn,
  REPORT_BADGE,
  ROLE_LABELS,
  USER_STATUS_BADGE,
  type AdminAd,
  type AdminUserRow,
  type UserReportRow,
} from "@/lib/admin";
import { supabase } from "@/lib/supabase";
import { formatPrice, timeAgo } from "@/lib/listings";

const STAFF_CHIP =
  "rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700";

function DetailLine({ children }: { children: React.ReactNode }) {
  return <li className="flex flex-wrap items-center gap-2 text-xs">{children}</li>;
}

export default function AdminUsersPage() {
  const { me } = useAdmin();
  const { user } = useAuth();
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [query, setQuery] = useState("");
  const [setup11, setSetup11] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Expanded detail panel
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [detailAds, setDetailAds] = useState<AdminAd[]>([]);
  const [detailReports, setDetailReports] = useState<UserReportRow[]>([]);
  const [detailError, setDetailError] = useState<string | null>(null);

  const load = useCallback(async (search?: string) => {
    const { data, error: err } = await supabase.rpc("admin_list_users", {
      p_limit: 500,
      // Server-side search: the RPC reaches EVERY account — the
      // default list only holds the newest 500 — so typing finds
      // older accounts that aren't in that window.
      p_search: search?.trim() ? search.trim() : null,
    });
    if (isMissingFn(err)) {
      setSetup11(true);
      return;
    }
    if (err) {
      setError(err.message);
      return;
    }
    if (Array.isArray(data)) setUsers(data as AdminUserRow[]);
  }, []);

  useEffect(() => {
    if (!can(me, "users.view")) return;
    (async () => {
      await load();
    })();
  }, [me, load]);

  // Debounced server-side search: typing re-queries with p_search so
  // results come from the whole database, not just the loaded batch.
  const firstSearch = useRef(true);
  useEffect(() => {
    if (firstSearch.current) {
      firstSearch.current = false; // the load above already ran
      return;
    }
    const t = setTimeout(() => void load(query), 300);
    return () => clearTimeout(t);
  }, [query, load]);

  /** Shared status change: suspend, ban or restore an account. */
  async function setUserStatus(
    u: AdminUserRow,
    status: "active" | "suspended" | "banned",
  ) {
    const question =
      status === "active"
        ? `Restore ${u.email}? They will be able to post, message and report again.`
        : `${status === "banned" ? "Ban" : "Suspend"} ${u.email}? They won't be able to post ads, message anyone or file reports.`;
    if (!confirm(question)) return;

    setBusyId(u.id);
    setNotice(null);
    setError(null);
    const { error: err } = await supabase.rpc("admin_set_user_status", {
      p_user_id: u.id,
      p_status: status,
      p_reason: null,
    });
    setBusyId(null);
    if (err) {
      setError(err.message);
      return;
    }
    setNotice(
      status === "active"
        ? "Account restored."
        : status === "banned"
          ? "Account banned."
          : "Account suspended.",
    );
    await load();
  }

  /** Grant or remove the public verified badge. */
  async function setVerified(u: AdminUserRow, verified: boolean) {
    if (
      !confirm(
        verified
          ? `Mark ${u.email} as verified? A ✓ badge shows on their ads.`
          : `Remove the verified badge from ${u.email}?`,
      )
    ) {
      return;
    }
    setBusyId(u.id);
    setNotice(null);
    setError(null);
    const { error: err } = await supabase.rpc("admin_verify_user", {
      p_user_id: u.id,
      p_verified: verified,
    });
    setBusyId(null);
    if (err) {
      setError(err.message);
      return;
    }
    setNotice(verified ? "Account verified." : "Verification removed.");
    await load();
  }

  /** Grant or remove the blue mark (RUN-27). */
  async function setBlue(u: AdminUserRow, blue: boolean) {
    if (
      !confirm(
        blue
          ? `Grant the blue mark to ${u.email}? A blue check shows next to their name.`
          : `Remove the blue mark from ${u.email}?`,
      )
    ) {
      return;
    }
    setBusyId(u.id);
    setNotice(null);
    setError(null);
    const { error: err } = await supabase.rpc("admin_set_blue_verified", {
      p_user_id: u.id,
      p_blue: blue,
    });
    setBusyId(null);
    if (err) {
      setError(
        isMissingFn(err)
          ? "Blue mark not set up yet — run RUN-THIS-IN-SUPABASE-27.sql in the Supabase SQL Editor first."
          : err.message,
      );
      return;
    }
    setNotice(blue ? "Blue mark granted." : "Blue mark removed.");
    await load();
  }

  /** Permanently delete an account (RUN-28 — owner only by default). */
  async function deleteUser(u: AdminUserRow) {
    if (
      !confirm(
        `DELETE ${u.email}? This permanently removes the account — all their ads, messages and followers. This cannot be undone.`,
      )
    ) {
      return;
    }
    setBusyId(u.id);
    setNotice(null);
    setError(null);
    const { error: err } = await supabase.rpc("admin_delete_user", {
      p_user_id: u.id,
    });
    setBusyId(null);
    if (err) {
      setError(
        isMissingFn(err)
          ? "Delete not set up yet — run RUN-THIS-IN-SUPABASE-28.sql in the Supabase SQL Editor first."
          : err.message,
      );
      return;
    }
    setNotice(`Deleted ${u.email}.`);
    await load();
  }

  /** Open/close the detail panel with this account's ads + reports. */
  async function toggleDetail(u: AdminUserRow) {
    if (expandedId === u.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(u.id);
    setDetailAds([]);
    setDetailReports([]);
    setDetailError(null);

    const [adsRes, repsRes] = await Promise.all([
      can(me, "ads.view")
        ? supabase.rpc("admin_ads")
        : Promise.resolve({ data: [], error: null }),
      supabase.rpc("admin_user_reports", { p_user_id: u.id }),
    ]);
    if (repsRes.error) {
      setDetailError(repsRes.error.message);
      return;
    }
    const allAds = Array.isArray(adsRes.data)
      ? (adsRes.data as AdminAd[])
      : [];
    setDetailAds(allAds.filter((a) => a.user_id === u.id));
    setDetailReports(
      Array.isArray(repsRes.data) ? (repsRes.data as UserReportRow[]) : [],
    );
  }

  if (!can(me, "users.view")) {
    return (
      <div>
        <PageHeader title="Users" />
        <NoPermissionCard what="user management" />
      </div>
    );
  }

  const canSuspend = can(me, "users.suspend");
  const canVerify = can(me, "users.verify");
  const canDelete = can(me, "users.delete");

  const q = query.trim().toLowerCase();
  const visible = q
    ? users.filter(
        (u) =>
          (u.email ?? "").toLowerCase().includes(q) ||
          (u.full_name ?? "").toLowerCase().includes(q) ||
          u.id.toLowerCase().includes(q),
      )
    : users;

  return (
    <div>
      <PageHeader title="Users">
        <button
          onClick={() => load()}
          className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:border-brand"
        >
          ↻ Refresh
        </button>
      </PageHeader>
      <p className="mt-1 text-sm text-zinc-500">
        {users.length} account{users.length === 1 ? "" : "s"} — search by email,
        name or ID, then open a row for their ads and reports.
      </p>

      <NoticeBar text={notice} />
      {error && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {setup11 && <SetupCard file="RUN-THIS-IN-SUPABASE-4.sql" />}

      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search email, name or user ID…"
        className="mt-4 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm focus:border-brand focus:outline-none sm:w-80"
      />

      {visible.length === 0 && !setup11 && (
        <EmptyCard>No accounts match.</EmptyCard>
      )}

      <ul className="mt-4 flex flex-col gap-3">
        {visible.map((u) => {
          const isSelf = u.id === user?.id;
          const isOwner = u.staff_role === "owner";
          const locked = isSelf || isOwner;
          const expanded = expandedId === u.id;
          const busy = busyId === u.id;

          return (
            <li
              key={u.id}
              className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 truncate text-sm font-semibold text-zinc-900">
                    {u.full_name || u.email || "unknown"}
                    {/* RUN-27 — blue mark (Facebook-style), names only */}
                    {u.blue_verified && (
                      <span
                        title="Verified by Tonlists"
                        aria-label="Verified by Tonlists"
                        className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#1877f2] text-[10px] font-bold leading-none text-white"
                      >
                        ✓
                      </span>
                    )}
                    {u.verified && (
                      <span className="rounded-full border border-brand/30 bg-brand-soft px-2 py-0.5 text-[11px] font-medium text-brand-dark">
                        ✓ Verified
                      </span>
                    )}
                    {u.staff_role && (
                      <span className={STAFF_CHIP}>
                        {ROLE_LABELS[u.staff_role as keyof typeof ROLE_LABELS] ?? u.staff_role}
                      </span>
                    )}
                    {isSelf && (
                      <span className="text-xs font-normal text-zinc-400">
                        (you)
                      </span>
                    )}
                  </p>
                  <p className="truncate text-xs text-zinc-500">
                    {u.email} · joined {timeAgo(u.created_at)} ·{" "}
                    {u.last_sign_in_at
                      ? `last seen ${timeAgo(u.last_sign_in_at)}`
                      : "never signed in"}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-zinc-500">
                    {u.ads} ad{u.ads === 1 ? "" : "s"}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      USER_STATUS_BADGE[u.status] ?? "bg-zinc-200 text-zinc-700"
                    }`}
                  >
                    {u.status}
                  </span>
                  <button
                    onClick={() => toggleDetail(u)}
                    className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium hover:border-brand"
                  >
                    {expanded ? "Hide details ▲" : "Ads & reports ▼"}
                  </button>
                </div>
              </div>

              {/* Actions */}
              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-3">
                {canSuspend && !locked && u.status === "active" && (
                  <>
                    <DangerButton
                      busy={busy}
                      onClick={() => setUserStatus(u, "suspended")}
                    >
                      Suspend
                    </DangerButton>
                    <DangerButton busy={busy} onClick={() => setUserStatus(u, "banned")}>
                      Ban
                    </DangerButton>
                  </>
                )}
                {canSuspend && !locked && u.status !== "active" && (
                  <GhostButton busy={busy} onClick={() => setUserStatus(u, "active")}>
                    Restore
                  </GhostButton>
                )}
                {canVerify && (
                  <GhostButton busy={busy} onClick={() => setVerified(u, !u.verified)}>
                    {u.verified ? "Remove verification" : "Verify account"}
                  </GhostButton>
                )}
                {canVerify && (
                  <GhostButton busy={busy} onClick={() => setBlue(u, !u.blue_verified)}>
                    {u.blue_verified ? "Remove blue mark" : "Grant blue"}
                  </GhostButton>
                )}
                {canDelete && !locked && (
                  <DangerButton busy={busy} onClick={() => deleteUser(u)}>
                    Delete
                  </DangerButton>
                )}
                {locked && (
                  <span className="text-xs text-zinc-400">
                    {isSelf
                      ? "You can't change your own account"
                      : "The owner account is protected"}
                  </span>
                )}
                {!canSuspend && !canVerify && !canDelete && (
                  <span className="text-xs text-zinc-400">
                    View-only — your role can&apos;t change accounts
                  </span>
                )}
              </div>

              {/* Detail panel: their ads + reports */}
              {expanded && (
                <div className="mt-3 border-t border-zinc-100 pt-3">
                  {detailError && (
                    <p className="text-xs text-red-600">{detailError}</p>
                  )}

                  <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
                    Their ads ({detailAds.length})
                  </p>
                  {detailAds.length === 0 ? (
                    <p className="mt-1 text-xs text-zinc-500">No ads.</p>
                  ) : (
                    <ul className="mt-1 flex flex-col gap-1">
                      {detailAds.map((ad) => (
                        <DetailLine key={ad.id}>
                          <Link
                            href={`/listings/${ad.id}`}
                            className="min-w-0 flex-1 truncate font-medium text-zinc-800 hover:text-brand-dark"
                          >
                            {ad.title}
                          </Link>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                              AD_BADGE[ad.status] ?? "bg-zinc-200 text-zinc-700"
                            }`}
                          >
                            {AD_LABEL[ad.status] ?? ad.status}
                          </span>
                          <span className="font-medium text-brand-dark">
                            {formatPrice(ad.price)}
                          </span>
                          <span className="text-zinc-400">
                            {timeAgo(ad.created_at)}
                          </span>
                        </DetailLine>
                      ))}
                    </ul>
                  )}

                  <p className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
                    Reports involving them ({detailReports.length})
                  </p>
                  {detailReports.length === 0 ? (
                    <p className="mt-1 text-xs text-zinc-500">No reports.</p>
                  ) : (
                    <ul className="mt-1 flex flex-col gap-1">
                      {detailReports.map((r) => (
                        <DetailLine key={r.id}>
                          <span className="font-medium text-zinc-800">
                            {r.reason}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                              REPORT_BADGE[r.status] ?? "bg-zinc-200 text-zinc-700"
                            }`}
                          >
                            {r.status}
                          </span>
                          <span className="text-zinc-500">
                            {r.filed_by_user
                              ? "filed by them"
                              : r.listing_title
                                ? `about "${r.listing_title}"`
                                : "about them"}
                          </span>
                          <span className="text-zinc-400">
                            {timeAgo(r.created_at)}
                          </span>
                        </DetailLine>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
