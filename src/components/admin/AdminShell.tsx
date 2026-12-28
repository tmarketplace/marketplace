"use client";

// Admin shell: signs the user in, verifies staff access server-side via
// admin_me(), renders the sidebar and swaps in setup/denied screens when
// access or a migration is missing. Pages inside get the result from
// useAdmin() — but remember: the database enforces access regardless.
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { ROLE_LABELS, type AdminMe, type StaffRole } from "@/lib/admin";

type Phase = "checking" | "setup" | "setup10" | "denied" | "ready";

type AdminContextValue = {
  me: AdminMe | null;
  phase: Phase;
  reload: () => void;
};

const AdminContext = createContext<AdminContextValue>({
  me: null,
  phase: "checking",
  reload: () => {},
});

export function useAdmin(): AdminContextValue {
  return useContext(AdminContext);
}

const NAV: { href: string; label: string; permission: string | null }[] = [
  { href: "/admin", label: "Dashboard", permission: null },
  { href: "/admin/moderation", label: "Moderation queue", permission: "ads.approve" },
  { href: "/admin/users", label: "Users", permission: "users.view" },
  { href: "/admin/ads", label: "All ads", permission: "ads.view" },
  { href: "/admin/reports", label: "Reports", permission: "reports.view" },
  { href: "/admin/payments", label: "Payments & pricing", permission: "payments.view" },
  { href: "/admin/banners", label: "Banners", permission: "payments.manage" },
  { href: "/admin/catalog", label: "Categories & locations", permission: "settings.manage" },
  { href: "/admin/staff", label: "Staff & roles", permission: "staff.manage" },
  { href: "/admin/audit", label: "Audit log", permission: "audit.view" },
];

function CenterScreen({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10">
      <h1 className="text-2xl font-bold">Admin</h1>
      <div className="mt-4 rounded-2xl border border-zinc-200 bg-white p-4 text-sm text-zinc-700 shadow-sm">
        {children}
      </div>
      <Link
        href="/"
        className="mt-4 inline-block text-sm font-medium text-brand-dark"
      >
        ← Back home
      </Link>
    </div>
  );
}

export function AdminShell({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [phase, setPhase] = useState<Phase>("checking");
  const [me, setMe] = useState<AdminMe | null>(null);

  const reload = useCallback(async () => {
    const { data: isAdmin, error: adminErr } = await supabase.rpc("is_admin");
    if (adminErr) {
      setPhase("setup");
      return;
    }
    if (!isAdmin) {
      setPhase("denied");
      return;
    }
    const { data, error } = await supabase.rpc("admin_me");
    if (error) {
      setPhase("setup10");
      return;
    }
    if (!data) {
      setPhase("denied");
      return;
    }
    setMe(data as AdminMe);
    setPhase("ready");
  }, []);

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);

  useEffect(() => {
    if (!user) return;
    (async () => {
      await reload();
    })();
  }, [user, reload]);

  if (loading || !user || phase === "checking") {
    return (
      <div className="flex flex-1 items-center justify-center py-24 text-sm text-zinc-500">
        {loading || !user ? "Loading…" : "Checking access…"}
      </div>
    );
  }

  if (phase === "setup") {
    return (
      <CenterScreen>
        Moderation isn&apos;t set up yet. Run{" "}
        <code className="rounded bg-amber-100 px-1">RUN-THIS-IN-SUPABASE.sql</code>{" "}
        in the Supabase SQL Editor, then reload this page.
      </CenterScreen>
    );
  }

  if (phase === "setup10") {
    return (
      <CenterScreen>
        Staff roles aren&apos;t set up yet. Run{" "}
        <code className="rounded bg-amber-100 px-1">
          RUN-THIS-IN-SUPABASE-3.sql
        </code>{" "}
        in the Supabase SQL Editor, then reload this page.
      </CenterScreen>
    );
  }

  if (phase === "denied") {
    return (
      <CenterScreen>
        You don&apos;t have access to this page. Your account must be added to{" "}
        <code className="rounded bg-zinc-200 px-1">admin_users</code> (the admin
        snippet at the bottom of{" "}
        <code className="rounded bg-zinc-200 px-1">RUN-THIS-IN-SUPABASE.sql</code>
        ) or to <code className="rounded bg-zinc-200 px-1">admin_staff</code>,
        then reload.
      </CenterScreen>
    );
  }

  const visibleNav = NAV.filter(
    (item) => !item.permission || me?.permissions.includes(item.permission),
  );
  const roleLabel = ROLE_LABELS[(me?.role ?? "moderator") as StaffRole] ??
    "Staff member";

  return (
    <AdminContext.Provider value={{ me, phase, reload }}>
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8 md:flex-row">
        {/* Sidebar */}
        <aside className="shrink-0 md:w-56">
          <div className="card p-3 md:sticky md:top-20">
            <p className="px-2 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
              Tonlists control centre
            </p>
            <nav className="mt-2 flex flex-col">
              {visibleNav.map((item) => {
                const active =
                  item.href === "/admin"
                    ? pathname === "/admin"
                    : pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`rounded-lg px-3 py-2 text-sm font-medium ${
                      active
                        ? "bg-brand-soft text-brand-dark"
                        : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
            <div className="mt-3 border-t border-zinc-100 px-3 pt-3">
              <p className="truncate text-xs font-medium text-zinc-700">
                {user.email}
              </p>
              <p className="text-[11px] text-zinc-400">{roleLabel}</p>
              <Link
                href="/"
                className="mt-2 inline-block text-xs font-medium text-brand-dark hover:underline"
              >
                ← Back to site
              </Link>
            </div>
          </div>
        </aside>

        {/* Page content */}
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </AdminContext.Provider>
  );
}
