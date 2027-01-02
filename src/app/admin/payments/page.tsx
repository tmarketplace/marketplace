"use client";

// Payments & pricing — the money side of Promote 2 (0015_premium.sql).
// Three sections, each gated by its own permission:
//   - Pricing card (settings.manage): prices live in premium_settings as
//     integer kobo; the form edits in ₦. Every price is ₦0 at launch and
//     free_allowance 0 = unlimited — raising them later is just a save.
//   - Recent payments (payments.view): RLS-scoped rows, last 50.
//   - Manual grant (payments.manage): the comp/support fallback that
//     writes the same entitlements Paystack would — audit-logged.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useAdmin } from "@/components/admin/AdminShell";
import {
  EmptyCard,
  GhostButton,
  NoPermissionCard,
  NoticeBar,
  PageHeader,
  SetupCard,
} from "@/components/admin/bits";
import { can, isMissingFn, type AdminUserRow } from "@/lib/admin";
import { koboToNaira, nairaToKobo } from "@/lib/payments";
import { setPricingPublic } from "@/lib/pricing";
import { supabase } from "@/lib/supabase";

type Pricing = {
  free_allowance: number;
  featured_kobo: number;
  pro_kobo: number;
  pack_size: number;
  pack_kobo: number;
  // Present after RUN-THIS-IN-SUPABASE-10.sql (0017); absent before it.
  bank_name?: string | null;
  bank_account_number?: string | null;
  bank_account_name?: string | null;
  // Present after RUN-THIS-IN-SUPABASE-11.sql (0018); absent before it.
  featured_7_kobo?: number;
  featured_14_kobo?: number;
  pro_annual_kobo?: number;
  top_ad_kobo?: number;
  top_ad_days?: number;
  banner_kobo?: number;
  updated_at?: string;
};

type PaymentRow = {
  id: string;
  created_at: string;
  purpose: string;
  amount_kobo: number;
  status: string;
  reference: string;
  user_id: string;
  category: string | null;
  quantity: number;
};

const inputCls =
  "rounded-lg border border-zinc-300 px-2 py-1.5 text-sm outline-none focus:border-brand bg-white";
const labelCls = "flex flex-col gap-1 text-[11px] font-medium text-zinc-500";
const cardCls = "rounded-xl border border-zinc-200 bg-white p-4 shadow-sm";
const thCls =
  "px-2 py-1 text-left text-[11px] font-semibold uppercase tracking-wide text-zinc-400";

const PURPOSE_LABEL: Record<string, string> = {
  post_fee: "Posting fee",
  featured_ad: "Featured ad",
  pro_seller: "Pro seller",
  ad_allowance: "Ad pack",
  top_ad: "Top Ad boost",
  banner_ad: "Banner advertising",
};

const PAY_BADGE: Record<string, string> = {
  success: "border border-emerald-200 bg-emerald-50 text-emerald-700",
  pending: "border border-amber-200 bg-amber-50 text-amber-700",
  failed: "border border-red-200 bg-red-50 text-red-700",
};

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function AdminPaymentsPage() {
  const { me } = useAdmin();

  const [setup, setSetup] = useState(false);
  const [pricing, setPricing] = useState<Pricing | null>(null);
  // Public pricing page switch (RUN-34): `null` = not read yet, "missing" =
  // the column isn't in premium_settings yet. Visitors see "hidden" either
  // way, so the site is identical before and after the SQL runs.
  const [pricingPage, setPricingPage] = useState<
    boolean | "missing" | null
  >(null);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [userEmails, setUserEmails] = useState<Record<string, string>>({});

  // Pricing form (values kept in ₦ as strings while editing). The 0018
  // fields only take effect once RUN-11 has extended admin_get/admin_set.
  const [form, setForm] = useState({
    allowance: "0",
    featured: "0",
    featured7: "0",
    featured14: "0",
    pro: "0",
    proAnnual: "0",
    topKobo: "0",
    topDays: "30",
    packSize: "10",
    pack: "0",
    banner: "0",
  });
  const setField =
    (key: keyof typeof form) =>
    (e: React.ChangeEvent<HTMLInputElement>) =>
      setForm((f) => ({ ...f, [key]: e.target.value }));

  // Bank-transfer details (0017) — strings while editing, like pricing.
  const [fBankName, setFBankName] = useState("");
  const [fBankNumber, setFBankNumber] = useState("");
  const [fBankHolder, setFBankHolder] = useState("");
  const [bankNotice, setBankNotice] = useState<string | null>(null);
  const [settling, setSettling] = useState<string | null>(null);

  // Manual-grant form.
  const [gSearch, setGSearch] = useState("");
  const [gResults, setGResults] = useState<AdminUserRow[]>([]);
  const [gUserId, setGUserId] = useState("");
  const [gKind, setGKind] = useState("pro_seller");
  const [gDays, setGDays] = useState("30");
  const [gQuantity, setGQuantity] = useState("10");
  const [gListingId, setGListingId] = useState("");

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // One place that turns an admin_get_premium_settings row into form
  // state — used by load() and after every save. New (0018) fields fall
  // back to their defaults on a pre-RUN-11 database.
  const applyPricing = useCallback((p: Pricing) => {
    setPricing(p);
    setForm({
      allowance: String(p.free_allowance),
      featured: String(p.featured_kobo / 100),
      featured7: String((p.featured_7_kobo ?? 0) / 100),
      featured14: String((p.featured_14_kobo ?? 0) / 100),
      pro: String(p.pro_kobo / 100),
      proAnnual: String((p.pro_annual_kobo ?? 0) / 100),
      topKobo: String((p.top_ad_kobo ?? 0) / 100),
      topDays: String(p.top_ad_days ?? 30),
      packSize: String(p.pack_size),
      pack: String(p.pack_kobo / 100),
      banner: String((p.banner_kobo ?? 0) / 100),
    });
    setFBankName(p.bank_name ?? "");
    setFBankNumber(p.bank_account_number ?? "");
    setFBankHolder(p.bank_account_name ?? "");
  }, []);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_get_premium_settings");
    if (isMissingFn(error)) {
      setSetup(true);
      return;
    }
    if (error) {
      setNotice(`Could not load pricing: ${error.message}`);
      return;
    }
    const p = data as Pricing | null;
    if (p) applyPricing(p);

    // Read straight from the table: admin_get_premium_settings is a
    // pre-existing RPC and RUN-34 deliberately doesn't touch it.
    const pub = await supabase
      .from("premium_settings")
      .select("pricing_page_public")
      .eq("id", 1)
      .maybeSingle();
    setPricingPage(pub.error ? "missing" : !!pub.data?.pricing_page_public);

    const { data: rows } = await supabase
      .from("payments")
      .select(
        "id, created_at, purpose, amount_kobo, status, reference, user_id, category, quantity",
      )
      .order("created_at", { ascending: false })
      .limit(50);
    const list = (rows as PaymentRow[] | null) ?? [];
    setPayments(list);

    // Buyer names need users.view (finance has payments.view only) —
    // without it we fall back to short ids in the table.
    if (can(me, "users.view") && list.length > 0) {
      const { data: users } = await supabase.rpc("admin_list_users", {
        p_limit: 500,
      });
      const map: Record<string, string> = {};
      for (const u of (users as AdminUserRow[] | null) ?? []) {
        if (u.email) map[u.id] = u.email;
      }
      setUserEmails(map);
    }
  }, [me, applyPricing]);

  useEffect(() => {
    (async () => {
      await load();
    })();
  }, [load]);

  async function savePricing() {
    setBusy(true);
    setNotice(null);
    const { data, error } = await supabase.rpc("admin_set_premium_settings", {
      p_free_allowance: Math.max(0, parseInt(form.allowance, 10) || 0),
      p_featured_kobo: nairaToKobo(form.featured),
      p_pro_kobo: nairaToKobo(form.pro),
      p_pack_size: Math.max(1, parseInt(form.packSize, 10) || 1),
      p_pack_kobo: nairaToKobo(form.pack),
      // 0018 fields — only sent once RUN-11 has added them, so a
      // pre-0018 database keeps saving the original five settings.
      ...(pricingReady
        ? {
            p_featured_7_kobo: nairaToKobo(form.featured7),
            p_featured_14_kobo: nairaToKobo(form.featured14),
            p_pro_annual_kobo: nairaToKobo(form.proAnnual),
            p_top_ad_kobo: nairaToKobo(form.topKobo),
            p_top_ad_days: Math.max(1, parseInt(form.topDays, 10) || 30),
            p_banner_kobo: nairaToKobo(form.banner),
          }
        : {}),
    });
    setBusy(false);
    if (error) {
      setNotice(`Save failed: ${error.message}`);
      return;
    }
    const p = data as Pricing | null;
    if (p) applyPricing(p);
    setNotice(
      "Pricing saved. New prices apply to the next order — already-granted entitlements are untouched.",
    );
  }

  // True once RUN-THIS-IN-SUPABASE-11.sql (0018) has added the tier,
  // Top Ad, annual and banner fields to admin_get_premium_settings.
  const pricingReady = pricing != null && "featured_7_kobo" in pricing;

  // True once RUN-THIS-IN-SUPABASE-10.sql (0017) has added the bank
  // columns to admin_get_premium_settings.
  const bankReady = pricing != null && "bank_name" in pricing;

  async function saveBank() {
    if (!bankReady) return;
    setBusy(true);
    setBankNotice(null);
    // NULL = unchanged is the RPC's convention; trimmed '' clears a field,
    // so an emptied form switches that part of bank transfer off.
    const { data, error } = await supabase.rpc("admin_set_premium_settings", {
      p_bank_name: fBankName.trim(),
      p_bank_account_number: fBankNumber.trim(),
      p_bank_account_name: fBankHolder.trim(),
    });
    setBusy(false);
    if (error) {
      setBankNotice(`Save failed: ${error.message}`);
      return;
    }
    const p = data as Pricing | null;
    if (p) {
      setFBankName(p.bank_name ?? "");
      setFBankNumber(p.bank_account_number ?? "");
      setFBankHolder(p.bank_account_name ?? "");
    }
    setBankNotice(
      "Bank details saved — buyers see them on the payment page. Clear all three fields to turn bank transfer off.",
    );
  }

  // RUN-34 — flip the public pricing page. One RPC, audit-logged as
  // settings.pricing_page; the header, footer, homepage CTA and the boost
  // buttons follow immediately through setPricingPublic (no reload).
  async function savePricingPage(next: boolean) {
    setBusy(true);
    setNotice(null);
    const { data, error } = await supabase.rpc(
      "admin_set_pricing_page_public",
      { p_public: next },
    );
    setBusy(false);
    if (error) {
      setNotice(`Save failed: ${error.message}`);
      return;
    }
    const value = !!(data as { pricing_page_public?: boolean } | null)
      ?.pricing_page_public;
    setPricingPage(value);
    setPricingPublic(value);
    setNotice(
      value
        ? "Pricing page is live — /pricing loads, and the header, footer and homepage link to it again."
        : "Pricing page is hidden — /pricing redirects home and every link to it is gone.",
    );
  }

  // "Mark as received" — settles a bank transfer through
  // settle_payment_order (payments.manage, enforced inside the RPC).
  // Passing the order's own amount is the success path; a mismatch marks
  // the row failed instead, so never settle an order you didn't verify.
  async function settle(row: PaymentRow) {
    setSettling(row.id);
    setNotice(null);
    const { data, error } = await supabase.rpc("settle_payment_order", {
      p_reference: row.reference,
      p_amount_kobo: row.amount_kobo,
    });
    setSettling(null);
    if (error) {
      setNotice(`Settle failed: ${error.message}`);
      return;
    }
    const res = data as { status?: string } | null;
    setNotice(
      res?.status === "failed"
        ? "Rejected — the amount didn't match the order."
        : "Received — the entitlement has been granted.",
    );
    await load();
  }

  async function searchUsers() {
    setBusy(true);
    const { data } = await supabase.rpc("admin_list_users", {
      p_search: gSearch.trim() || null,
      p_limit: 20,
    });
    setGResults((data as AdminUserRow[] | null) ?? []);
    setBusy(false);
  }

  async function grant() {
    if (!gUserId) {
      setNotice("Search for a user and pick one first.");
      return;
    }
    if (
      (gKind === "featured_ad" || gKind === "top_ad") &&
      !UUID_RE.test(gListingId.trim())
    ) {
      setNotice(
        "Featured and Top boosts need the ad's UUID (from its /listings/… URL).",
      );
      return;
    }
    setBusy(true);
    setNotice(null);
    const { data, error } = await supabase.rpc("admin_grant_entitlement", {
      p_user_id: gUserId,
      p_kind: gKind,
      p_days: Math.max(0, parseInt(gDays, 10) || 0),
      p_quantity: Math.max(1, parseInt(gQuantity, 10) || 1),
      p_listing_id:
        gKind === "featured_ad" || gKind === "top_ad"
          ? gListingId.trim()
          : null,
    });
    setBusy(false);
    if (error) {
      setNotice(`Grant failed: ${error.message}`);
      return;
    }
    const res = data as { revoked?: boolean } | null;
    setNotice(
      res?.revoked
        ? "Boost removed from the ad."
        : `Granted: ${PURPOSE_LABEL[gKind] ?? gKind} for ${
            gResults.find((u) => u.id === gUserId)?.email ?? "the user"
          }.`,
    );
    if (res?.revoked) setGListingId("");
  }

  if (!can(me, "payments.view")) {
    return (
      <div>
        <PageHeader title="Payments & pricing" />
        <NoPermissionCard what="payments" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Payments & pricing">
        <GhostButton busy={false} onClick={() => void load()}>
          Refresh
        </GhostButton>
      </PageHeader>
      <NoticeBar text={notice} />

      {setup && <SetupCard file="RUN-THIS-IN-SUPABASE-8.sql" />}

      {!setup && (
        <p className="text-sm text-zinc-500">
          Prices are live: a ₦0 order grants instantly without Paystack. Above
          ₦0, buyers pay by bank transfer (enter your account below) or by card
          when the Paystack key exists. Buyers only see them on /pricing while
          that page is switched on below.
        </p>
      )}

      {/* ---------------- pricing card ---------------- */}
      {!setup && can(me, "settings.manage") && pricing && (
        <section className={cardCls}>
          <h2 className="text-sm font-semibold text-zinc-800">
            Platform pricing
          </h2>
          <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-5">
            <label className={labelCls}>
              Free live ads (0 = unlimited)
              <input
                className={inputCls}
                inputMode="numeric"
                value={form.allowance}
                onChange={setField("allowance")}
              />
            </label>
            {pricingReady && (
              <label className={labelCls}>
                Featured ad (₦ / 7 days)
                <input
                  className={inputCls}
                  inputMode="decimal"
                  value={form.featured7}
                  onChange={setField("featured7")}
                />
              </label>
            )}
            {pricingReady && (
              <label className={labelCls}>
                Featured ad (₦ / 14 days)
                <input
                  className={inputCls}
                  inputMode="decimal"
                  value={form.featured14}
                  onChange={setField("featured14")}
                />
              </label>
            )}
            <label className={labelCls}>
              Featured ad (₦ / 30 days)
              <input
                className={inputCls}
                inputMode="decimal"
                value={form.featured}
                onChange={setField("featured")}
              />
            </label>
            {pricingReady && (
              <label className={labelCls}>
                Top Ad (₦)
                <input
                  className={inputCls}
                  inputMode="decimal"
                  value={form.topKobo}
                  onChange={setField("topKobo")}
                />
              </label>
            )}
            {pricingReady && (
              <label className={labelCls}>
                Top Ad — days
                <input
                  className={inputCls}
                  inputMode="numeric"
                  value={form.topDays}
                  onChange={setField("topDays")}
                />
              </label>
            )}
            <label className={labelCls}>
              Pro seller (₦ / 30 days)
              <input
                className={inputCls}
                inputMode="decimal"
                value={form.pro}
                onChange={setField("pro")}
              />
            </label>
            {pricingReady && (
              <label className={labelCls}>
                Pro seller (₦ / 365 days)
                <input
                  className={inputCls}
                  inputMode="decimal"
                  value={form.proAnnual}
                  onChange={setField("proAnnual")}
                />
              </label>
            )}
            <label className={labelCls}>
              Post pack — ads
              <input
                className={inputCls}
                inputMode="numeric"
                value={form.packSize}
                onChange={setField("packSize")}
              />
            </label>
            <label className={labelCls}>
              Post pack — price (₦)
              <input
                className={inputCls}
                inputMode="decimal"
                value={form.pack}
                onChange={setField("pack")}
              />
            </label>
            {pricingReady && (
              <label className={labelCls}>
                Banner (₦ / campaign)
                <input
                  className={inputCls}
                  inputMode="decimal"
                  value={form.banner}
                  onChange={setField("banner")}
                />
              </label>
            )}
          </div>
          <div className="mt-3 flex items-center gap-3">
            <GhostButton busy={busy} onClick={() => void savePricing()}>
              {busy ? "Saving…" : "Save pricing"}
            </GhostButton>
            <span className="text-[11px] text-zinc-500">
              {pricing.updated_at
                ? `Last saved ${new Date(pricing.updated_at).toLocaleString(
                    "en-NG",
                  )}`
                : ""}
              {" · "}per-category posting fees arrive with the posting-fee UI.
            </span>
          </div>
        </section>
      )}

      {/* ---------------- public pricing page switch (RUN-34) ---------------- */}
      {!setup && can(me, "settings.manage") && pricingPage !== null && (
        <section className={cardCls}>
          <h2 className="text-sm font-semibold text-zinc-800">
            Public pricing page
          </h2>
          <p className="mt-1 text-[11px] text-zinc-500">
            While this is off, /pricing redirects to the homepage and every
            link to it disappears — header, footer, the homepage banner and
            the Go Pro / Boost buttons. Switching it on needs no deploy.
          </p>
          {pricingPage === "missing" ? (
            <div className="mt-3">
              <SetupCard file="RUN-THIS-IN-SUPABASE-34.sql" />
            </div>
          ) : (
            <label className="mt-3 flex w-fit cursor-pointer items-center gap-3">
              <input
                type="checkbox"
                checked={pricingPage}
                disabled={busy}
                onChange={(e) => void savePricingPage(e.target.checked)}
                className="h-4 w-4 rounded border-zinc-300 accent-emerald-600"
              />
              <span className="text-sm text-zinc-700">
                Show the pricing page at /pricing
              </span>
            </label>
          )}
        </section>
      )}

      {/* ---------------- bank transfer details ---------------- */}
      {!setup && can(me, "settings.manage") && pricing && (
        <section className={cardCls}>
          <h2 className="text-sm font-semibold text-zinc-800">
            Bank transfer details
          </h2>
          <p className="mt-1 text-[11px] text-zinc-500">
            Shown to buyers on the payment page when they pick bank transfer —
            the account money should land in. Save at least the account number
            to offer it; clear all three fields to turn bank transfer off.
          </p>
          {!bankReady && (
            <div className="mt-3">
              <SetupCard file="RUN-THIS-IN-SUPABASE-10.sql" />
            </div>
          )}
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
            <label className={labelCls}>
              Bank name
              <input
                className={inputCls}
                placeholder="e.g. GTBank"
                value={fBankName}
                onChange={(e) => setFBankName(e.target.value)}
              />
            </label>
            <label className={labelCls}>
              Account number
              <input
                className={inputCls}
                inputMode="numeric"
                placeholder="0123456789"
                value={fBankNumber}
                onChange={(e) => setFBankNumber(e.target.value)}
              />
            </label>
            <label className={labelCls}>
              Account name
              <input
                className={inputCls}
                placeholder="e.g. Tonlists Ltd"
                value={fBankHolder}
                onChange={(e) => setFBankHolder(e.target.value)}
              />
            </label>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={busy || !bankReady}
              onClick={() => void saveBank()}
              className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium hover:border-brand disabled:opacity-50"
            >
              {busy ? "Saving…" : "Save bank details"}
            </button>
            {bankNotice ? (
              <span className="text-[11px] text-zinc-500">{bankNotice}</span>
            ) : null}
          </div>
        </section>
      )}

      {/* ---------------- awaiting bank transfer ---------------- */}
      {can(me, "payments.manage") &&
        payments.some((p) => p.status === "pending") && (
          <section className={cardCls}>
            <h2 className="text-sm font-semibold text-zinc-800">
              Awaiting bank transfer (
              {payments.filter((p) => p.status === "pending").length})
            </h2>
            <p className="mt-1 text-[11px] text-zinc-500">
              Check your bank app first — &quot;Mark as received&quot; grants
              the entitlement instantly and can&apos;t be undone from here.
            </p>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-zinc-200">
                    <th className={thCls}>When</th>
                    <th className={thCls}>Buyer</th>
                    <th className={thCls}>What</th>
                    <th className={thCls}>Amount</th>
                    <th className={thCls}>Reference</th>
                    <th className={`${thCls} text-right`}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {payments
                    .filter((p) => p.status === "pending")
                    .map((row) => (
                      <tr
                        key={row.id}
                        className="border-b border-zinc-100 last:border-0"
                      >
                        <td className="px-2 py-1.5 whitespace-nowrap text-zinc-500">
                          {new Date(row.created_at).toLocaleString("en-NG", {
                            dateStyle: "medium",
                            timeStyle: "short",
                          })}
                        </td>
                        <td className="max-w-[200px] truncate px-2 py-1.5">
                          {userEmails[row.user_id] ??
                            `${row.user_id.slice(0, 8)}…`}
                        </td>
                        <td className="px-2 py-1.5">
                          {PURPOSE_LABEL[row.purpose] ?? row.purpose}
                          {row.category ? ` · ${row.category}` : ""}
                          {row.quantity > 1 ? ` ×${row.quantity}` : ""}
                        </td>
                        <td className="px-2 py-1.5 whitespace-nowrap font-medium">
                          {koboToNaira(row.amount_kobo)}
                        </td>
                        <td className="px-2 py-1.5 font-mono text-[11px] text-zinc-400">
                          {row.reference}
                        </td>
                        <td className="px-2 py-1.5 text-right">
                          <button
                            type="button"
                            disabled={settling !== null}
                            onClick={() => void settle(row)}
                            className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium hover:border-brand disabled:opacity-50"
                          >
                            {settling === row.id
                              ? "Settling…"
                              : "Mark as received"}
                          </button>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

      {/* ---------------- recent payments ---------------- */}
      <section className={cardCls}>
        <h2 className="text-sm font-semibold text-zinc-800">
          Recent payments
        </h2>
        {payments.length === 0 ? (
          <div className="mt-3">
            <EmptyCard>
              No payments yet. ₦0 orders still land here with status
              &quot;success&quot; — the trail starts the day prices go live.
            </EmptyCard>
          </div>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-zinc-200">
                  <th className={thCls}>When</th>
                  <th className={thCls}>Buyer</th>
                  <th className={thCls}>What</th>
                  <th className={thCls}>Amount</th>
                  <th className={thCls}>Status</th>
                  <th className={thCls}>Reference</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((row) => (
                  <tr
                    key={row.id}
                    className="border-b border-zinc-100 last:border-0"
                  >
                    <td className="px-2 py-1.5 whitespace-nowrap text-zinc-500">
                      {new Date(row.created_at).toLocaleString("en-NG", {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </td>
                    <td className="max-w-[200px] truncate px-2 py-1.5">
                      {userEmails[row.user_id] ??
                        `${row.user_id.slice(0, 8)}…`}
                    </td>
                    <td className="px-2 py-1.5">
                      {PURPOSE_LABEL[row.purpose] ?? row.purpose}
                      {row.category ? ` · ${row.category}` : ""}
                      {row.quantity > 1 ? ` ×${row.quantity}` : ""}
                    </td>
                    <td className="px-2 py-1.5 whitespace-nowrap font-medium">
                      {koboToNaira(row.amount_kobo)}
                    </td>
                    <td className="px-2 py-1.5">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                          PAY_BADGE[row.status] ?? "bg-zinc-100 text-zinc-600"
                        }`}
                      >
                        {row.status}
                      </span>
                    </td>
                    <td className="px-2 py-1.5 font-mono text-[11px] text-zinc-400">
                      {row.reference}
                      {row.purpose === "banner_ad" &&
                        row.status === "success" && (
                          <Link
                            href={`/admin/banners?payment=${row.id}`}
                            className="mt-0.5 block font-sans text-[11px] font-semibold text-emerald-700 hover:underline"
                          >
                            Upload creative →
                          </Link>
                        )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* ---------------- manual grant ---------------- */}
      {can(me, "payments.manage") && (
        <section className={cardCls}>
          <h2 className="text-sm font-semibold text-zinc-800">
            Grant an entitlement (comps & make-goods)
          </h2>
          <p className="mt-1 text-[11px] text-zinc-500">
            Writes the same entitlement a successful payment would — audit-logged
            under your account. Featured ad or Top Ad with days = 0 removes the
            boost from the ad.
          </p>
          <div className="mt-3 flex gap-2">
            <input
              className={`${inputCls} w-full md:max-w-xs`}
              placeholder="Search buyers by email…"
              value={gSearch}
              onChange={(e) => setGSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void searchUsers();
                }
              }}
            />
            <GhostButton busy={busy} onClick={() => void searchUsers()}>
              Search
            </GhostButton>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
            <label className={`${labelCls} col-span-2`}>
              User
              <select
                className={inputCls}
                value={gUserId}
                onChange={(e) => setGUserId(e.target.value)}
              >
                <option value="">
                  {gResults.length
                    ? "Pick a user…"
                    : "Search first…"}
                </option>
                {gResults.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.email ?? u.id.slice(0, 8)} ({u.ads} ads)
                  </option>
                ))}
              </select>
            </label>
            <label className={labelCls}>
              Entitlement
              <select
                className={inputCls}
                value={gKind}
                onChange={(e) => setGKind(e.target.value)}
              >
                <option value="pro_seller">Pro seller badge</option>
                <option value="featured_ad">Featured ad</option>
                <option value="top_ad">Top Ad boost</option>
                <option value="ad_allowance">Ad-allowance pack</option>
              </select>
            </label>
            <label className={labelCls}>
              {gKind === "ad_allowance" ? "Ads in pack" : "Days"}
              <input
                className={inputCls}
                inputMode="numeric"
                value={gKind === "ad_allowance" ? gQuantity : gDays}
                onChange={(e) =>
                  gKind === "ad_allowance"
                    ? setGQuantity(e.target.value)
                    : setGDays(e.target.value)
                }
              />
            </label>
            {(gKind === "featured_ad" || gKind === "top_ad") && (
              <label className={`${labelCls} col-span-2 md:col-span-4`}>
                Ad UUID (from the ad&apos;s /listings/… URL — days = 0 removes
                the boost)
                <input
                  className={inputCls}
                  placeholder="00000000-0000-0000-0000-000000000000"
                  value={gListingId}
                  onChange={(e) => setGListingId(e.target.value)}
                />
              </label>
            )}
          </div>

          <div className="mt-3">
            <GhostButton busy={busy} onClick={() => void grant()}>
              {busy ? "Working…" : "Grant entitlement"}
            </GhostButton>
          </div>
        </section>
      )}
    </div>
  );
}
