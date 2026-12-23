"use client";

// Audit log: every recorded admin action — who did what, and when.
// Read-only. Written by database triggers and log_admin_action().
import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/AdminShell";
import {
  EmptyCard,
  NoPermissionCard,
  NoticeBar,
  PageHeader,
} from "@/components/admin/bits";
import { can, isMissingFn, type AuditRow } from "@/lib/admin";
import { supabase } from "@/lib/supabase";
import { timeAgo } from "@/lib/listings";

function DetailsChips({ details }: { details: Record<string, unknown> }) {
  const entries = Object.entries(details ?? {});
  if (entries.length === 0) return null;
  return (
    <span className="ml-1 inline-flex flex-wrap gap-1 align-middle">
      {entries.map(([k, v]) => (
        <span
          key={k}
          className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] text-zinc-600"
        >
          {k}={String(v)}
        </span>
      ))}
    </span>
  );
}

export default function AuditPage() {
  const { me } = useAdmin();
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [query, setQuery] = useState("");
  const [setup10, setSetup10] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_audit_log", {
      p_limit: 500,
    });
    setNotice(null);
    if (isMissingFn(error)) {
      setSetup10(true);
      return;
    }
    if (error) {
      setNotice(`Error: ${error.message}`);
      return;
    }
    if (Array.isArray(data)) setRows(data as AuditRow[]);
  }, []);

  useEffect(() => {
    if (!can(me, "audit.view")) return;
    (async () => {
      await load();
    })();
  }, [me, load]);

  if (!can(me, "audit.view")) {
    return (
      <div>
        <PageHeader title="Audit log" />
        <NoPermissionCard what="the audit log" />
      </div>
    );
  }

  const q = query.trim().toLowerCase();
  const visible = q
    ? rows.filter(
        (r) =>
          r.action.toLowerCase().includes(q) ||
          (r.actor_email ?? "").toLowerCase().includes(q) ||
          r.target_type.toLowerCase().includes(q) ||
          (r.target_id ?? "").toLowerCase().includes(q) ||
          JSON.stringify(r.details).toLowerCase().includes(q),
      )
    : rows;

  return (
    <div>
      <PageHeader title="Audit log">
        <button
          onClick={load}
          className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:border-emerald-600"
        >
          ↻ Refresh
        </button>
      </PageHeader>
      <p className="mt-1 text-sm text-zinc-500">
        Every important administrative action, recorded with who and when. Newest
        first — up to 500 entries.
      </p>

      <NoticeBar text={notice} />
      {setup10 && (
        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          The audit log isn&apos;t set up yet. Run{" "}
          <code className="rounded bg-amber-100 px-1">
            RUN-THIS-IN-SUPABASE-3.sql
          </code>{" "}
          in the Supabase SQL Editor, then reload.
        </div>
      )}

      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Filter by person, action or target…"
        className="mt-4 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none sm:w-80"
      />

      {visible.length === 0 && !setup10 && (
        <EmptyCard>No audit entries match.</EmptyCard>
      )}

      <ul className="mt-4 flex flex-col gap-2">
        {visible.map((row) => (
          <li
            key={row.id}
            className="rounded-lg border border-zinc-200 bg-white px-3 py-2 shadow-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-zinc-500">
                <span className="font-medium text-zinc-800">
                  {row.actor_email ?? "system"}
                </span>{" "}
                · <span className="font-mono text-zinc-700">{row.action}</span> ·{" "}
                {row.target_type}
                {row.target_id ? ` ${row.target_id.slice(0, 8)}` : ""}
              </span>
              <span className="text-[11px] text-zinc-400">
                {timeAgo(row.created_at)}
              </span>
            </div>
            <div className="mt-1 text-xs text-zinc-600">
              <DetailsChips details={row.details} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
