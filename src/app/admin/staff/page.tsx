"use client";

// Staff & roles: the owner adds staff by email, changes roles and
// suspends or removes accounts. Every change is enforced and audited
// in the database (owner-only, nobody can edit their own record).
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
  GRANTABLE_ROLES,
  isMissingFn,
  ROLE_LABELS,
  type StaffRole,
  type StaffRow,
} from "@/lib/admin";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { timeAgo } from "@/lib/listings";

const STATUS_BADGE: Record<string, string> = {
  active: "border border-emerald-200 bg-emerald-50 text-emerald-700",
  suspended: "border border-red-200 bg-red-50 text-red-700",
};

export default function StaffPage() {
  const { me } = useAdmin();
  const { user } = useAuth();
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<StaffRole>("moderator");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error: err } = await supabase.rpc("admin_list_staff");
    if (isMissingFn(err)) return; // shell already shows the setup card
    if (err) {
      setError(err.message);
      return;
    }
    if (Array.isArray(data)) setStaff(data as StaffRow[]);
  }, []);

  useEffect(() => {
    if (!can(me, "staff.manage")) return;
    (async () => {
      await load();
    })();
  }, [me, load]);

  /** Run an owner-only RPC and surface its error text to the user. */
  async function run(
    fn: string,
    args: Record<string, unknown>,
    ok: string,
  ): Promise<boolean> {
    setBusy(true);
    setError(null);
    setNotice(null);
    const { error: err } = await supabase.rpc(fn, args);
    setBusy(false);
    if (err) {
      setError(err.message);
      return false;
    }
    setNotice(ok);
    await load();
    return true;
  }

  function addStaff(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    const entered = email.trim();
    run(
      "admin_add_staff",
      { p_email: entered, p_role: role },
      `Added ${entered} as ${ROLE_LABELS[role]}.`,
    ).then((ok) => {
      if (ok) setEmail("");
    });
  }

  if (!can(me, "staff.manage")) {
    return (
      <div>
        <PageHeader title="Staff & roles" />
        <NoPermissionCard what="staff management" />
      </div>
    );
  }

  const myId = user?.id;

  return (
    <div>
      <PageHeader title="Staff & roles">
        <button
          onClick={load}
          className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:border-emerald-600"
        >
          ↻ Refresh
        </button>
      </PageHeader>
      <p className="mt-1 text-sm text-zinc-500">
        Only the owner can be here. Staff get exactly the permissions their
        role includes — nothing more.
      </p>

      <NoticeBar text={notice} />
      {error && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Add staff */}
      <form
        onSubmit={addStaff}
        className="mt-4 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm"
      >
        <p className="text-sm font-semibold text-zinc-900">Add a staff member</p>
        <p className="mt-0.5 text-xs text-zinc-500">
          They need a Tonlists account already — enter the email they sign up
          with.
        </p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="their@email.com"
            className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none sm:w-72"
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as StaffRole)}
            className="rounded-lg border border-zinc-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
          >
            {GRANTABLE_ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={busy || !email.trim()}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {busy ? "…" : "Add"}
          </button>
        </div>
      </form>

      {/* Staff list */}
      {staff.length === 0 ? (
        <EmptyCard>No staff accounts yet.</EmptyCard>
      ) : (
        <ul className="mt-4 flex flex-col gap-3">
          {staff.map((s) => {
            const isMe = s.user_id === myId;
            return (
              <li
                key={s.user_id}
                className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-zinc-900">
                      {s.full_name || s.email || "unknown"}
                      {isMe && (
                        <span className="ml-2 text-xs font-normal text-zinc-400">
                          (you)
                        </span>
                      )}
                    </p>
                    <p className="truncate text-xs text-zinc-500">
                      {s.email} · added {timeAgo(s.created_at)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        STATUS_BADGE[s.status] ?? "bg-zinc-200 text-zinc-700"
                      }`}
                    >
                      {s.status}
                    </span>
                    <span className="rounded-full border border-zinc-300 bg-zinc-50 px-2 py-0.5 text-[11px] font-medium text-zinc-700">
                      {ROLE_LABELS[s.role] ?? s.role}
                    </span>
                  </div>
                </div>

                {!isMe && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-3">
                    <select
                      value={s.role}
                      disabled={busy}
                      onChange={(e) =>
                        run(
                          "admin_set_staff",
                          {
                            p_user_id: s.user_id,
                            p_role: e.target.value,
                            p_status: s.status,
                          },
                          "Role updated.",
                        )
                      }
                      className="rounded-lg border border-zinc-300 px-2 py-1.5 text-xs focus:border-emerald-600 focus:outline-none disabled:opacity-50"
                    >
                      {[s.role, ...GRANTABLE_ROLES.filter((r) => r !== s.role)]
                        .filter((r, i, arr) => arr.indexOf(r) === i)
                        .map((r) => (
                          <option key={r} value={r}>
                            {ROLE_LABELS[r] ?? r}
                          </option>
                        ))}
                    </select>

                    {s.role !== "owner" && (
                      <GhostButton
                        busy={busy}
                        onClick={() =>
                          run(
                            "admin_set_staff",
                            {
                              p_user_id: s.user_id,
                              p_role: s.role,
                              p_status:
                                s.status === "active" ? "suspended" : "active",
                            },
                            s.status === "active"
                              ? "Account suspended."
                              : "Account restored.",
                          )
                        }
                      >
                        {s.status === "active" ? "Suspend" : "Restore"}
                      </GhostButton>
                    )}

                    {s.role !== "owner" && (
                      <DangerButton
                        busy={busy}
                        onClick={() => {
                          if (
                            confirm(
                              `Remove ${s.email || "this account"} from staff?`,
                            )
                          ) {
                            run(
                              "admin_remove_staff",
                              { p_user_id: s.user_id },
                              "Removed from staff.",
                            );
                          }
                        }}
                      >
                        Remove
                      </DangerButton>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
