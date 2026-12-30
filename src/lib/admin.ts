// Shared types, badges and data loaders for the admin area.
// Everything here talks to Supabase directly — access is enforced in the
// database (RLS + security-definer functions), never by hiding buttons.
import { supabase } from "@/lib/supabase";
import type { Listing } from "@/lib/listings";

/** A listing plus the owner's identity — only ever returned to admins. */
export type AdminAd = Listing & {
  owner_email: string | null;
  owner_name: string | null;
};

export type AdminStats = {
  ads_total: number;
  ads_active: number;
  ads_pending: number;
  ads_sold: number;
  ads_removed: number;
  reports_open: number;
  users: number;
  conversations: number;
};

export type ReportRow = {
  id: string;
  listing_id: string | null;
  reason: string;
  details: string | null;
  status: string;
  created_at: string;
  listing: { id: string; title: string; status: string } | null;
};

export type StaffRow = {
  user_id: string;
  role: StaffRole;
  status: "active" | "suspended";
  created_at: string;
  email: string | null;
  full_name: string | null;
};

export type AuditRow = {
  id: string;
  actor_id: string | null;
  action: string;
  target_type: string;
  target_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
  actor_email: string | null;
};

/** What admin_me() returns for a signed-in staff member. */
export type AdminMe = {
  role: string;
  permissions: string[];
};

/** A row from admin_list_users() — accounts with their moderation state. */
export type AdminUserRow = {
  id: string;
  email: string | null;
  created_at: string;
  last_sign_in_at: string | null;
  full_name: string | null;
  verified: boolean;
  /** RUN-27 — absent until the SQL has run (admin_list_users omits it). */
  blue_verified?: boolean;
  status: "active" | "suspended" | "banned";
  status_reason: string | null;
  staff_role: string | null;
  ads: number;
  reports_filed: number;
};

/** A row from admin_user_reports() — reports involving one account. */
export type UserReportRow = {
  id: string;
  reason: string;
  details: string | null;
  status: string;
  created_at: string;
  listing_id: string | null;
  listing_title: string | null;
  filed_by_user: boolean;
  reported_the_user: boolean;
};

export const USER_STATUS_BADGE: Record<string, string> = {
  active: "border border-emerald-200 bg-emerald-50 text-emerald-700",
  suspended: "border border-amber-200 bg-amber-50 text-amber-700",
  banned: "border border-red-200 bg-red-50 text-red-700",
};

export type StaffRole =
  | "owner"
  | "administrator"
  | "moderator"
  | "support"
  | "finance";

export const ROLE_LABELS: Record<StaffRole, string> = {
  owner: "Owner",
  administrator: "Administrator",
  moderator: "Moderator",
  support: "Customer Support",
  finance: "Finance Manager",
};

/** Roles the owner can grant (the owner role is assigned deliberately). */
export const GRANTABLE_ROLES: StaffRole[] = [
  "administrator",
  "moderator",
  "support",
  "finance",
];

export const AD_BADGE: Record<string, string> = {
  active: "border border-emerald-200 bg-emerald-50 text-emerald-700",
  pending: "border border-amber-200 bg-amber-50 text-amber-700",
  sold: "border border-sky-200 bg-sky-50 text-sky-700",
  removed: "bg-zinc-200 text-zinc-700",
};

export const AD_LABEL: Record<string, string> = {
  active: "Live",
  pending: "In review",
  sold: "Sold",
  removed: "Hidden",
};

export const REPORT_BADGE: Record<string, string> = {
  open: "border border-amber-200 bg-amber-50 text-amber-700",
  reviewed: "border border-emerald-200 bg-emerald-50 text-emerald-700",
  dismissed: "bg-zinc-200 text-zinc-700",
};

export type AdStatusFilter = "all" | "active" | "pending" | "sold" | "removed";

export const STATUS_FILTERS: { id: AdStatusFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "active", label: "Live" },
  { id: "pending", label: "In review" },
  { id: "sold", label: "Sold" },
  { id: "removed", label: "Hidden" },
];

export function can(me: AdminMe | null, permission: string): boolean {
  return !!me && me.permissions.includes(permission);
}

/**
 * Load everything the dashboard, queue and ads pages need in one go.
 * Returns "setup9" when the 0009 ad-manager functions aren't set up yet.
 */
export async function loadAdminData(): Promise<
  { ads: AdminAd[]; stats: AdminStats | null; reports: ReportRow[] } | "setup9"
> {
  const [adsRes, statsRes, repsRes] = await Promise.all([
    supabase.rpc("admin_ads"),
    supabase.rpc("admin_stats"),
    supabase
      .from("reports")
      .select("*, listing:listings(id, title, status)")
      .order("created_at", { ascending: false })
      .limit(200),
  ]);

  if (
    adsRes.error &&
    /does not exist|could not find the function/i.test(adsRes.error.message)
  ) {
    return "setup9";
  }

  return {
    ads: Array.isArray(adsRes.data) ? (adsRes.data as AdminAd[]) : [],
    stats: (statsRes.data as AdminStats | null) ?? null,
    reports: (repsRes.data as ReportRow[] | null) ?? [],
  };
}

/**
 * Record an admin action in the audit log. Listing status changes and
 * deletes are already logged by a database trigger, so this is for
 * actions the app performs directly (report decisions, etc.).
 */
export async function logAction(
  action: string,
  targetType: string,
  targetId: string,
  details?: Record<string, unknown>,
): Promise<void> {
  const { error } = await supabase.rpc("log_admin_action", {
    p_action: action,
    p_target_type: targetType,
    p_target_id: targetId,
    p_details: details ?? null,
  });
  if (error) console.error("audit log failed:", error.message);
}

/** True when an error means a SQL migration hasn't been run yet. */
export function isMissingFn(error: { message: string } | null): boolean {
  return !!error && /does not exist|could not find the function/i.test(error.message);
}
