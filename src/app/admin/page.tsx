"use client";

// Admin dashboard: headline stats, quick links to each section the signed-in
// staff member may use, and the most recent audit-log entries.
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/AdminShell";
import {
  EmptyCard,
  NoticeBar,
  PageHeader,
  SetupCard,
  Stat,
} from "@/components/admin/bits";
import {
  can,
  isMissingFn,
  ROLE_LABELS,
  type AdminStats,
  type AuditRow,
} from "@/lib/admin";
import { supabase } from "@/lib/supabase";
import { timeAgo } from "@/lib/listings";

const LINKS: {
  href: string;
  label: string;
  description: string;
  permission: string | null;
}[] = [
  {
    href: "/admin/moderation",
    label: "Moderation queue",
    description: "Approve or reject ads waiting for review",
    permission: "ads.approve",
  },
  {
    href: "/admin/users",
    label: "Users",
    description: "Search accounts, suspend, ban or verify",
    permission: "users.view",
  },
  {
    href: "/admin/ads",
    label: "All ads",
    description: "Search, hide, restore or delete any ad",
    permission: "ads.view",
  },
  {
    href: "/admin/reports",
    label: "Reports & complaints",
    description: "Investigate what users have flagged",
    permission: "reports.view",
  },
  {
    href: "/admin/catalog",
    label: "Categories & locations",
    description: "Edit the dropdowns, chips and filters everywhere",
    permission: "settings.manage",
  },
  {
    href: "/admin/staff",
    label: "Staff & roles",
    description: "Add staff and give out permissions",
    permission: "staff.manage",
  },
  {
    href: "/admin/audit",
    label: "Audit log",
    description: "Who did what, and when",
    permission: "audit.view",
  },
];

export default function AdminDashboardPage() {
  const { me } = useAdmin();
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [recent, setRecent] = useState<AuditRow[]>([]);
  const [setup9, setSetup9] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [statsRes, auditRes] = await Promise.all([
      supabase.rpc("admin_stats"),
      can(me, "audit.view")
        ? supabase.rpc("admin_audit_log", { p_limit: 8 })
        : Promise.resolve({ data: null, error: null }),
    ]);
    setNotice(null);

    if (isMissingFn(statsRes.error)) {
      setSetup9(true);
      return;
    }
    if (statsRes.error) {
      setNotice(`Error: ${statsRes.error.message}`);
      return;
    }
    setStats(statsRes.data as AdminStats | null);
    if (Array.isArray(auditRes.data)) setRecent(auditRes.data as AuditRow[]);
  }, [me]);

  useEffect(() => {
    (async () => {
      await load();
    })();
  }, [load]);

  const visibleLinks = LINKS.filter(
    (l) => !l.permission || can(me, l.permission),
  );

  return (
    <div>
      <PageHeader title="Dashboard">
        <button
          onClick={load}
          className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:border-emerald-600"
        >
          ↻ Refresh
        </button>
      </PageHeader>

      <p className="mt-1 text-sm text-zinc-500">
        Welcome back,{" "}
        <span className="font-medium text-zinc-700">
          {me ? ROLE_LABELS[(me.role as keyof typeof ROLE_LABELS) ?? ""] ?? "Staff" : "Staff"}
        </span>{" "}
        — your worldwide marketplace overview.
      </p>

      <NoticeBar text={notice} />
      {setup9 && <SetupCard file="RUN-THIS-IN-SUPABASE-2.sql" />}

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

      <h2 className="mt-8 text-sm font-semibold uppercase tracking-wide text-zinc-500">
        Main administration
      </h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {visibleLinks.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm transition hover:border-emerald-400"
          >
            <p className="text-sm font-semibold text-zinc-900">{l.label}</p>
            <p className="mt-1 text-xs text-zinc-500">{l.description}</p>
          </Link>
        ))}
      </div>

      {can(me, "audit.view") && (
        <>
          <h2 className="mt-8 text-sm font-semibold uppercase tracking-wide text-zinc-500">
            Recent activity
          </h2>
          {recent.length === 0 ? (
            <EmptyCard>No admin actions recorded yet.</EmptyCard>
          ) : (
            <ul className="mt-3 flex flex-col gap-2">
              {recent.map((row) => (
                <li
                  key={row.id}
                  className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-600 shadow-sm"
                >
                  <span className="font-medium text-zinc-800">
                    {row.actor_email ?? "system"}
                  </span>{" "}
                  <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono">
                    {row.action}
                  </span>{" "}
                  {row.target_type}
                  {row.target_id ? ` ${row.target_id.slice(0, 8)}` : ""} ·{" "}
                  {timeAgo(row.created_at)}
                </li>
              ))}
            </ul>
          )}
          <Link
            href="/admin/audit"
            className="mt-3 inline-block text-sm font-medium text-emerald-700 hover:underline"
          >
            View full audit log →
          </Link>
        </>
      )}
    </div>
  );
}
