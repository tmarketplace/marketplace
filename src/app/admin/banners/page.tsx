"use client";

// Banner advertising (0018) — the fulfilment half of the banner product.
// The buyer pays purpose='banner_ad' on /pricing (or by bank transfer,
// settled from /admin/payments); Tony then uploads the artwork here.
// Rows live in public.banners; images live in the public 'banners'
// storage bucket — both writable only with payments.manage (RLS from
// 0018). Public pages (BannerSlot) only ever see live banners.
//
// Before RUN-THIS-IN-SUPABASE-11.sql the table doesn't exist — the
// load error shows the setup card instead of a broken page.
import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/AdminShell";
import {
  EmptyCard,
  GhostButton,
  NoPermissionCard,
  NoticeBar,
  PageHeader,
  SetupCard,
} from "@/components/admin/bits";
import { can } from "@/lib/admin";
import { koboToNaira } from "@/lib/payments";
import { supabase } from "@/lib/supabase";

type BannerRow = {
  id: string;
  placement: string;
  category: string | null;
  image_path: string;
  link_url: string | null;
  start_at: string;
  end_at: string | null;
  status: string;
  notes: string | null;
  created_at: string;
  // 0019 — present only after RUN-12; load() probes for them.
  buyer_id?: string | null;
  payment_id?: string | null;
};

// A settled banner payment the admin can attach a creative to.
type BannerPay = {
  id: string;
  user_id: string;
  reference: string;
  amount_kobo: number;
  created_at: string;
};

const inputCls =
  "rounded-lg border border-zinc-300 px-2 py-1.5 text-sm outline-none focus:border-brand bg-white";
const labelCls = "flex flex-col gap-1 text-[11px] font-medium text-zinc-500";
const cardCls = "rounded-xl border border-zinc-200 bg-white p-4 shadow-sm";
const thCls =
  "px-2 py-1 text-left text-[11px] font-semibold uppercase tracking-wide text-zinc-400";

function bannerUrl(imagePath: string): string {
  return `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/banners/${imagePath}`;
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export default function AdminBannersPage() {
  const { me } = useAdmin();
  const [setup, setSetup] = useState(false);
  const [rows, setRows] = useState<BannerRow[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // create form
  const [file, setFile] = useState<File | null>(null);
  const [fileSeed, setFileSeed] = useState(0);
  const [placement, setPlacement] = useState<"homepage" | "category">(
    "homepage",
  );
  const [category, setCategory] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [notes, setNotes] = useState("");
  // 0019 — link the creative to the buyer + the payment it fulfils so
  // it lights up on their "Your banner ads" dashboard. The whole
  // linking UI stays hidden until RUN-12 has added the columns.
  const [canLink, setCanLink] = useState(false);
  const [bannerPays, setBannerPays] = useState<BannerPay[]>([]);
  const [userEmails, setUserEmails] = useState<Record<string, string>>({});
  const [linkedPayIds, setLinkedPayIds] = useState<string[]>([]);
  const [buyerId, setBuyerId] = useState("");
  const [paymentId, setPaymentId] = useState("");

  const load = useCallback(async () => {
    // 0019 columns only exist after RUN-12 — probe first so a pre-RUN-12
    // database keeps loading (and inserting) the original shape.
    const probe = await supabase.from("banners").select("buyer_id").limit(1);
    const link = !probe.error;
    setCanLink(link);
    const { data, error } = await supabase
      .from("banners")
      .select(
        link
          ? "id, placement, category, image_path, link_url, start_at, end_at, status, notes, created_at, buyer_id, payment_id"
          : "id, placement, category, image_path, link_url, start_at, end_at, status, notes, created_at",
      )
      // 0020 tombstones stay out of the list — Delete means gone.
      .neq("status", "removed")
      .order("created_at", { ascending: false });
    if (error) {
      if (error.message.includes("banners")) {
        setSetup(true); // table missing — RUN-11 not run yet
      } else {
        setNotice(`Could not load banners: ${error.message}`);
      }
      return;
    }
    // The conditional select string defeats supabase-js's type-level
    // parser (it can't parse a union of two literal shapes) — the
    // runtime rows are BannerRow either way.
    setRows((data as unknown as BannerRow[]) ?? []);
  }, []);

  // 0019 — candidates for the buyer/payment selects, plus the
  // auto-default: the OLDEST banner payment nobody has fulfilled yet.
  // With a payment waiting, uploading the creative links itself — the
  // buyer's dashboard then shows the live status and expiry. Explicit
  // "No buyer linked" still wins (createBanner only sends what's set).
  // Re-run after every upload so the next creative primes itself too.
  // Failures (pre-RUN-12 columns, missing users.view) leave the
  // selects empty — same fallbacks as the Payments page.
  async function applyLinkDefaults() {
    const { data: bp } = await supabase
      .from("payments")
      .select("id, user_id, reference, amount_kobo, created_at")
      .eq("purpose", "banner_ad")
      .eq("status", "success")
      .order("created_at", { ascending: false });
    setBannerPays((bp as BannerPay[] | null) ?? []);
    const { data: linked } = await supabase
      .from("banners")
      .select("payment_id")
      .not("payment_id", "is", null);
    const linkedIds = ((linked as { payment_id: string }[] | null) ?? []).map(
      (r) => r.payment_id,
    );
    setLinkedPayIds(linkedIds);
    const { data: users } = await supabase.rpc("admin_list_users", {
      p_limit: 500,
    });
    const map: Record<string, string> = {};
    for (const u of (users as { id: string; email: string | null }[] | null) ??
      []) {
      if (u.email) map[u.id] = u.email;
    }
    setUserEmails(map);

    const unfulfilled = ((bp as BannerPay[] | null) ?? []).filter(
      (p) => !linkedIds.includes(p.id),
    );
    const oldest = unfulfilled[unfulfilled.length - 1]; // newest first
    if (oldest) {
      setBuyerId((prev) => prev || oldest.user_id);
      setPaymentId((prev) => prev || oldest.id);
      setNotes((prev) =>
        prev.trim()
          ? prev
          : `${oldest.reference} · ${
              map[oldest.user_id] ?? oldest.user_id.slice(0, 8)
            }`,
      );
    }
  }

  useEffect(() => {
    (async () => {
      await load();
      const { data: cats } = await supabase
        .from("categories")
        .select("name")
        .order("name");
      setCategories(((cats as { name: string }[] | null) ?? []).map((c) => c.name));
      await applyLinkDefaults();
    })();
  }, [load]);

  // Fulfilled from /admin/payments — the "Upload creative →" link on a
  // settled banner payment lands here with ?payment=<id>, preselecting
  // the buyer and the payment so the upload is one click. Sets Notes
  // too: whichever effect wins the race, the reference matches the
  // payment on screen.
  useEffect(() => {
    const pid = new URLSearchParams(window.location.search).get("payment");
    if (!pid) return;
    (async () => {
      const { data } = await supabase
        .from("payments")
        .select("id, user_id, reference")
        .eq("id", pid)
        .maybeSingle();
      if (data) {
        setBuyerId(data.user_id);
        setPaymentId(data.id);
        // Unconditional: this link is the explicit intent, so its
        // reference must win over any auto-defaulted Notes. Re-runs
        // once userEmails arrives and upgrades the id to an address.
        setNotes(
          `${data.reference} · ${userEmails[data.user_id] ?? data.user_id.slice(0, 8)}`,
        );
      }
    })();
  }, [userEmails]);

  // 0019 — choosing a buyer defaults the payment to their newest
  // banner order nobody has fulfilled yet: the happy path is one select.
  function pickBuyer(uid: string) {
    setBuyerId(uid);
    const mine = bannerPays.filter(
      (p) => p.user_id === uid && !linkedPayIds.includes(p.id),
    );
    const chosen = mine[0] ?? bannerPays.find((p) => p.user_id === uid);
    setPaymentId(chosen?.id ?? "");
    if (chosen && !notes.trim()) {
      setNotes(
        `${chosen.reference} · ${
          userEmails[chosen.user_id] ?? chosen.user_id.slice(0, 8)
        }`,
      );
    }
  }

  // Choosing a payment implies its buyer, and drops the reference into
  // Notes when it's still empty.
  function pickPayment(pid: string) {
    setPaymentId(pid);
    const p = bannerPays.find((x) => x.id === pid);
    if (!p) return;
    setBuyerId((prev) => prev || p.user_id);
    if (!notes.trim()) {
      setNotes(
        `${p.reference} · ${
          userEmails[p.user_id] ?? p.user_id.slice(0, 8)
        }`,
      );
    }
  }

  async function createBanner() {
    if (!file) {
      setNotice("Choose a banner image first.");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setNotice("Image must be 2 MB or smaller.");
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const { data } = await supabase.auth.getUser();
      const ext = (file.name.split(".").pop() || "png").toLowerCase();
      const path = `admin/${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 8)}.${ext}`;
      const { error: upErr } = await supabase.storage
        .from("banners")
        .upload(path, file, {
          upsert: false,
          contentType: file.type || `image/${ext}`,
        });
      if (upErr) {
        setNotice(`Upload failed: ${upErr.message}`);
        return;
      }
      const { error } = await supabase.from("banners").insert({
        placement,
        category: placement === "category" && category ? category : null,
        image_path: path,
        link_url: linkUrl.trim() || null,
        start_at: startDate
          ? new Date(`${startDate}T00:00:00`).toISOString()
          : new Date().toISOString(),
        end_at: endDate ? new Date(`${endDate}T23:59:59`).toISOString() : null,
        notes: notes.trim() || null,
        created_by: data.user?.id ?? null,
        // 0019 — only sent once RUN-12 has added the columns, so a
        // pre-RUN-12 database still saves the original shape.
        ...(canLink && buyerId ? { buyer_id: buyerId } : {}),
        ...(canLink && paymentId ? { payment_id: paymentId } : {}),
      });
      if (error) {
        await supabase.storage.from("banners").remove([path]); // no orphans
        setNotice(`Could not save banner: ${error.message}`);
        return;
      }
      setFile(null);
      setFileSeed((s) => s + 1);
      setLinkUrl("");
      setStartDate("");
      setEndDate("");
      setNotes("");
      setBuyerId("");
      setPaymentId("");
      setNotice(
        "Banner published — it's live now (or from its start date), and shows on the buyer's My ads dashboard.",
      );
      await load();
      // Re-prime: if another banner payment is still waiting, the form
      // picks it up for the next upload.
      await applyLinkDefaults();
    } finally {
      setBusy(false);
    }
  }

  async function toggle(b: BannerRow) {
    setBusy(true);
    setNotice(null);
    const next = b.status === "active" ? "paused" : "active";
    const { error } = await supabase
      .from("banners")
      .update({ status: next })
      .eq("id", b.id);
    setBusy(false);
    if (error) {
      setNotice(`Update failed: ${error.message}`);
      return;
    }
    setNotice(
      next === "paused"
        ? "Banner paused — hidden on every page."
        : "Banner live again.",
    );
    await load();
  }

  async function remove(b: BannerRow) {
    if (
      !confirm(
        `Delete this ${b.placement} banner? It disappears from every page immediately and the buyer's dashboard shows it as "Removed". The image is deleted — this cannot be undone.`,
      )
    ) {
      return;
    }
    setBusy(true);
    setNotice(null);
    // 0020: keep the row as a tombstone so the buyer who paid still
    // gets a truthful card ("Removed") instead of "artwork being
    // prepared". Before RUN-13 the status check refuses 'removed' —
    // fall back to the old hard delete so Delete keeps working.
    let { error } = await supabase
      .from("banners")
      .update({ status: "removed" })
      .eq("id", b.id);
    if (error) {
      ({ error } = await supabase.from("banners").delete().eq("id", b.id));
    }
    if (!error) {
      // Best effort: the row is the source of truth, the file is not.
      await supabase.storage.from("banners").remove([b.image_path]);
    }
    setBusy(false);
    setNotice(error ? `Delete failed: ${error.message}` : "Banner removed.");
    if (!error) await load();
  }

  if (!can(me, "payments.manage")) {
    return (
      <div>
        <PageHeader title="Banners" />
        <NoPermissionCard what="banners" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Banners">
        <GhostButton busy={false} onClick={() => void load()}>
          Refresh
        </GhostButton>
      </PageHeader>
      <NoticeBar text={notice} />

      {setup && <SetupCard file="RUN-THIS-IN-SUPABASE-11.sql" />}

      {/* ---------------- create ---------------- */}
      {!setup && (
        <section className={cardCls}>
          <h2 className="text-sm font-semibold text-zinc-800">New banner</h2>
          <p className="mt-1 text-[11px] text-zinc-500">
            The buyer pays first (on /pricing, or by bank transfer settled
            under Payments) — this page places the creative. Upload wide
            artwork (PNG/JPG, up to 2 MB; ~1200×300 works well), pick where
            it shows, and it goes live immediately or on its start date.
            Link the buyer below and the banner also appears on their
            &ldquo;Your banner ads&rdquo; dashboard with its status and
            expiry.
          </p>
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
            <label className={labelCls}>
              Image
              <input
                key={fileSeed}
                type="file"
                accept="image/*"
                className={inputCls}
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </label>
            <label className={labelCls}>
              Placement
              <select
                className={inputCls}
                value={placement}
                onChange={(e) =>
                  setPlacement(e.target.value as "homepage" | "category")
                }
              >
                <option value="homepage">Homepage (under the hero)</option>
                <option value="category">Category / browse pages</option>
              </select>
            </label>
            {placement === "category" && (
              <label className={labelCls}>
                Category (blank = every category)
                <select
                  className={inputCls}
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  <option value="">Every category</option>
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className={labelCls}>
              Click-through URL (optional)
              <input
                className={inputCls}
                placeholder="https://your-business.com"
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
              />
            </label>
            <label className={labelCls}>
              Start date (blank = now)
              <input
                type="date"
                className={inputCls}
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </label>
            <label className={labelCls}>
              End date (blank = runs until paused)
              <input
                type="date"
                className={inputCls}
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </label>
            {canLink && (
              <>
                <label className={labelCls}>
                  Buyer (optional — shows on their dashboard)
                  <select
                    className={inputCls}
                    value={buyerId}
                    onChange={(e) => pickBuyer(e.target.value)}
                  >
                    <option value="">No buyer linked</option>
                    {[...new Set(bannerPays.map((p) => p.user_id))].map(
                      (uid) => (
                        <option key={uid} value={uid}>
                          {userEmails[uid] ?? `${uid.slice(0, 8)}…`}
                        </option>
                      ),
                    )}
                  </select>
                </label>
                <label className={labelCls}>
                  Payment fulfilled (optional)
                  <select
                    className={inputCls}
                    value={paymentId}
                    onChange={(e) => pickPayment(e.target.value)}
                  >
                    <option value="">No payment linked</option>
                    {bannerPays
                      .filter((p) => !buyerId || p.user_id === buyerId)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.reference} · {koboToNaira(p.amount_kobo)}
                          {linkedPayIds.includes(p.id) ? " · fulfilled" : ""}
                        </option>
                      ))}
                  </select>
                </label>
              </>
            )}
            <label className={`${labelCls} md:col-span-3`}>
              Notes — who bought it / payment reference
              <input
                className={inputCls}
                placeholder="e.g. Acme Ltd · TNL-… (bank transfer received)"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </label>
          </div>
          <div className="mt-3 flex items-center gap-3">
            <GhostButton busy={busy} onClick={() => void createBanner()}>
              {busy ? "Publishing…" : "Publish banner"}
            </GhostButton>
            <span className="text-[11px] text-zinc-500">
              Live banners appear on the homepage and browse pages instantly.
            </span>
          </div>
        </section>
      )}

      {/* ---------------- list ---------------- */}
      {!setup && (
        <section className={cardCls}>
          <h2 className="text-sm font-semibold text-zinc-800">
            All banners ({rows.length})
          </h2>
          {rows.length === 0 ? (
            <div className="mt-3">
              <EmptyCard>
                No banners yet. Paid banner orders show up under Payments
                &amp; pricing — upload the creative here when they arrive.
              </EmptyCard>
            </div>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-zinc-200">
                    <th className={thCls}>Banner</th>
                    <th className={thCls}>Shows on</th>
                    <th className={thCls}>Window</th>
                    {canLink && <th className={thCls}>Buyer</th>}
                    <th className={thCls}>Status</th>
                    <th className={thCls}>Notes</th>
                    <th className={`${thCls} text-right`}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((b) => (
                    <tr
                      key={b.id}
                      className="border-b border-zinc-100 last:border-0"
                    >
                      <td className="px-2 py-1.5">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={bannerUrl(b.image_path)}
                          alt=""
                          loading="lazy"
                          className="h-10 w-24 rounded border border-zinc-100 bg-zinc-50 object-cover"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        {b.placement === "homepage" ? "Homepage" : "Category"}
                        {b.category ? ` · ${b.category}` : ""}
                      </td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-zinc-500">
                        {fmtDate(b.start_at)} →{" "}
                        {b.end_at ? fmtDate(b.end_at) : "until paused"}
                      </td>
                      {canLink && (
                        <td className="px-2 py-1.5">
                          {b.buyer_id ? (
                            <>
                              <div className="max-w-[160px] truncate">
                                {userEmails[b.buyer_id] ??
                                  `${b.buyer_id.slice(0, 8)}…`}
                              </div>
                              {b.payment_id && (
                                <div className="font-mono text-[11px] text-zinc-400">
                                  {bannerPays.find(
                                    (p) => p.id === b.payment_id,
                                  )?.reference ?? "linked"}
                                </div>
                              )}
                            </>
                          ) : (
                            <span className="text-zinc-400">—</span>
                          )}
                        </td>
                      )}
                      <td className="px-2 py-1.5">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                            b.status === "active"
                              ? "bg-emerald-100 text-emerald-700"
                              : "bg-zinc-100 text-zinc-600"
                          }`}
                        >
                          {b.status}
                        </span>
                      </td>
                      <td className="max-w-[220px] truncate px-2 py-1.5 text-zinc-500">
                        {b.notes ?? "—"}
                      </td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-right">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void toggle(b)}
                          className="rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs font-medium hover:border-brand disabled:opacity-50"
                        >
                          {b.status === "active" ? "Pause" : "Resume"}
                        </button>{" "}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void remove(b)}
                          className="rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-medium text-red-600 hover:border-red-400 disabled:opacity-50"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
