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

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("banners")
      .select(
        "id, placement, category, image_path, link_url, start_at, end_at, status, notes, created_at",
      )
      .order("created_at", { ascending: false });
    if (error) {
      if (error.message.includes("banners")) {
        setSetup(true); // table missing — RUN-11 not run yet
      } else {
        setNotice(`Could not load banners: ${error.message}`);
      }
      return;
    }
    setRows((data as BannerRow[]) ?? []);
  }, []);

  useEffect(() => {
    (async () => {
      await load();
      const { data: cats } = await supabase
        .from("categories")
        .select("name")
        .order("name");
      setCategories(((cats as { name: string }[] | null) ?? []).map((c) => c.name));
    })();
  }, [load]);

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
      setNotice("Banner published — it's live now (or from its start date).");
      await load();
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
        `Delete this ${b.placement} banner? The image is removed too — this cannot be undone.`,
      )
    ) {
      return;
    }
    setBusy(true);
    setNotice(null);
    const { error } = await supabase.from("banners").delete().eq("id", b.id);
    if (!error) {
      // Best effort: the row is the source of truth, the file is not.
      await supabase.storage.from("banners").remove([b.image_path]);
    }
    setBusy(false);
    setNotice(error ? `Delete failed: ${error.message}` : "Banner deleted.");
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
