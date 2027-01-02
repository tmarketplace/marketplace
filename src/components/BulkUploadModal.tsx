"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { supabase } from "@/lib/supabase";
import { koboToNaira } from "@/lib/payments";
import { loadPublicCatalog, fetchSubcategories } from "@/lib/catalog";
import {
  CSV_HEADERS,
  downloadSampleCsv,
  rowsToObjects,
  validateRows,
  type CatalogForCsv,
  type NormalizedRow,
  type BulkRow,
} from "@/lib/csv";

type Step = "choose" | "preview" | "busy" | "done";

export default function BulkUploadModal({
  open,
  onClose,
  onPublished,
}: {
  open: boolean;
  onClose: () => void;
  onPublished: () => void;
}) {
  const [mounted, setMounted] = useState(false);
  const [step, setStep] = useState<Step>("choose");
  const [fileName, setFileName] = useState<string | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [rows, setRows] = useState<NormalizedRow[]>([]);
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [publishedCount, setPublishedCount] = useState(0);
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const catalogRef = useRef<CatalogForCsv | null>(null);

  // Portal mount gate (avoids SSR document access). setTimeout keeps the
  // setState out of the synchronous effect body (react-hooks lint rule).
  useEffect(() => {
    const t = setTimeout(() => setMounted(true), 0);
    return () => clearTimeout(t);
  }, []);

  // Body scroll lock while open.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  // Esc to close.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !publishing) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, publishing]);

  const validRows: BulkRow[] = useMemo(
    () => rows.map((r) => r.valid).filter((r): r is BulkRow => r !== null),
    [rows],
  );
  const errorCount = rows.filter((r) => r.errors.length > 0).length;

  async function ensureCatalog(): Promise<CatalogForCsv> {
    if (catalogRef.current) return catalogRef.current;
    const c = await loadPublicCatalog();
    const catalog: CatalogForCsv = {
      categories: c.categories,
      states: c.states,
      cities: c.cities,
    };
    catalogRef.current = catalog;
    return catalog;
  }

  async function handleFile(file: File) {
    setParseError(null);
    setPublishError(null);
    setFileName(file.name);

    const name = file.name.toLowerCase();
    if (!name.endsWith(".csv")) {
      setParseError("Please choose a .csv file.");
      return;
    }

    let text = "";
    try {
      text = await file.text();
    } catch {
      setParseError("Could not read that file.");
      return;
    }

    const { headers, records, rowNumbers } = rowsToObjects(text);
    if (headers.length === 0) {
      setParseError("The CSV file looks empty.");
      return;
    }

    // Gentle header check (by name, not position).
    const lower = new Set(headers);
    const missing = ["title", "price", "category", "state", "city"].filter(
      (h) => !lower.has(h),
    );
    if (missing.length > 0) {
      setParseError(
        `Missing required column(s): ${missing.join(", ")}. Download the sample template to see the expected format.`,
      );
      return;
    }

    if (records.length === 0) {
      setParseError("No data rows found. Add at least one listing row below the header.");
      return;
    }
    if (records.length > 200) {
      setParseError(`This file has ${records.length} rows. Please upload at most 200 rows at a time.`);
      return;
    }

    let catalog: CatalogForCsv;
    try {
      catalog = await ensureCatalog();
    } catch {
      setParseError("Could not load categories. Check your connection and try again.");
      return;
    }

    // Fetch subcategories for the unique categories present in the file.
    const uniqueCats = Array.from(
      new Set(
        records
          .map((r) => (r.category ?? "").trim())
          .filter(Boolean)
          .map((raw) => {
            const match = catalog.categories.find(
              (c) => c.name.toLowerCase() === raw.toLowerCase(),
            );
            return match?.name ?? raw;
          }),
      ),
    );

    const subcatEntries = await Promise.all(
      uniqueCats.map(async (cat) => {
        try {
          const names = await fetchSubcategories(cat);
          return [cat, names] as const;
        } catch {
          return [cat, null] as const; // unavailable -> accept as-is
        }
      }),
    );
    const subcatsByCategory: Record<string, string[] | null> = {};
    for (const [cat, names] of subcatEntries) subcatsByCategory[cat] = names;

    const normalized = validateRows(records, rowNumbers, catalog, subcatsByCategory);
    setRows(normalized);
    setStep("preview");
  }

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (f) await handleFile(f);
    e.target.value = "";
  }

  async function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer.files?.[0];
    if (f) await handleFile(f);
  }

  async function publish() {
    if (validRows.length === 0 || publishing) return;
    setPublishing(true);
    setPublishError(null);
    setStep("busy");

    const { data, error } = await supabase.rpc("bulk_publish_listings", {
      p_rows: validRows,
    });

    setPublishing(false);
    if (error) {
      const msg = error.message || "Could not publish listings.";
      if (/bulk_publish_listings|Could not find the function/i.test(msg)) {
        setPublishError(
          "This needs one small database update that hasn't been applied yet (RUN-THIS-IN-SUPABASE-35.sql). Ask the site owner to run it in Supabase, then try again.",
        );
      } else {
        setPublishError(msg);
      }
      setStep("preview");
      return;
    }

    const count = Array.isArray(data) ? data.length : validRows.length;
    setPublishedCount(count);
    setStep("done");
    onPublished();
  }

  if (!open || !mounted) return null;

  const modal = (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Bulk upload CSV"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !publishing) onClose();
      }}
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-xl sm:rounded-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-zinc-200 px-5 py-4">
          <div>
            <p className="text-base font-extrabold tracking-tight text-zinc-900">
              📥 Bulk upload CSV
            </p>
            <p className="mt-0.5 text-xs text-zinc-500">
              Import multiple Tonlists Direct products at once. Only your official store can use this.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={publishing}
            className="rounded-lg px-2 py-1 text-sm font-semibold text-zinc-500 hover:bg-zinc-100 disabled:opacity-50"
            aria-label="Close"
          >
            ✕
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto px-5 py-4">
          {step === "choose" && (
            <div className="space-y-4">
              <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4">
                <p className="text-sm font-semibold text-zinc-800">1. Get the template</p>
                <p className="mt-1 text-xs text-zinc-500">
                  Use these exact headers:{" "}
                  <span className="font-mono text-[11px] text-zinc-700">
                    {CSV_HEADERS.join(", ")}
                  </span>
                </p>
                <button
                  type="button"
                  onClick={downloadSampleCsv}
                  className="btn btn-secondary mt-3 px-4 py-2 text-xs"
                >
                  Download sample CSV template
                </button>
              </div>

              <div>
                <p className="mb-2 text-sm font-semibold text-zinc-800">2. Upload your CSV</p>
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(true);
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={onDrop}
                  className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition ${
                    dragOver
                      ? "border-emerald-500 bg-emerald-50"
                      : "border-zinc-300 bg-white hover:border-zinc-400"
                  }`}
                >
                  <p className="text-sm font-semibold text-zinc-700">
                    Drop your .csv file here
                  </p>
                  <p className="mt-1 text-xs text-zinc-500">or</p>
                  <button
                    type="button"
                    onClick={() => inputRef.current?.click()}
                    className="btn btn-primary mt-3 px-4 py-2 text-xs"
                  >
                    Choose file
                  </button>
                  <input
                    ref={inputRef}
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={onPick}
                  />
                  <p className="mt-3 text-[11px] text-zinc-400">
                    Up to 200 rows per upload. Image URLs should be full http(s) links separated by <span className="font-mono">|</span>.
                  </p>
                </div>
              </div>

              {parseError && (
                <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                  {parseError}
                </p>
              )}
            </div>
          )}

          {step === "preview" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-zinc-800">
                    Preview {fileName ? <span className="font-normal text-zinc-500">— {fileName}</span> : null}
                  </p>
                  <p className="mt-0.5 text-xs text-zinc-500">
                    <span className="font-semibold text-emerald-700">{validRows.length} ready</span>
                    {errorCount > 0 ? (
                      <span className="text-red-600"> · {errorCount} row{errorCount === 1 ? "" : "s"} with issues (will be skipped)</span>
                    ) : (
                      <span> · no issues found</span>
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setStep("choose");
                    setRows([]);
                    setParseError(null);
                    setPublishError(null);
                  }}
                  className="btn btn-ghost px-3 py-2 text-xs"
                >
                  Choose a different file
                </button>
              </div>

              {publishError && (
                <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                  {publishError}
                </p>
              )}

              <div className="overflow-x-auto rounded-xl border border-zinc-200">
                <table className="min-w-full text-left text-xs">
                  <thead className="bg-zinc-50 text-[11px] uppercase tracking-wide text-zinc-500">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Row</th>
                      <th className="px-3 py-2 font-semibold">Title</th>
                      <th className="px-3 py-2 font-semibold">Price (₦)</th>
                      <th className="px-3 py-2 font-semibold">Category</th>
                      <th className="px-3 py-2 font-semibold">City</th>
                      <th className="px-3 py-2 font-semibold">Images</th>
                      <th className="px-3 py-2 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {rows.map((r) => {
                      const ok = r.errors.length === 0;
                      return (
                        <tr key={r.row} className={ok ? "bg-white" : "bg-red-50/40"}>
                          <td className="px-3 py-2 text-zinc-400">{r.row}</td>
                          <td className="max-w-[220px] truncate px-3 py-2 font-medium text-zinc-800">
                            {r.valid?.title || "—"}
                          </td>
                          <td className="px-3 py-2 text-zinc-700">
                            {r.valid ? koboToNaira(r.valid.price) : r.displayPrice || "—"}
                          </td>
                          <td className="px-3 py-2 text-zinc-700">{r.valid?.category || "—"}</td>
                          <td className="px-3 py-2 text-zinc-700">{r.displayCity}</td>
                          <td className="px-3 py-2 text-zinc-700">{r.imageCount}</td>
                          <td className="px-3 py-2">
                            {ok ? (
                              <span className="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                                Ready
                              </span>
                            ) : (
                              <div className="space-y-1">
                                <span className="inline-flex rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                                  Issue
                                </span>
                                <ul className="list-disc pl-4 text-[11px] text-red-600">
                                  {r.errors.map((er, idx) => (
                                    <li key={idx}>{er.msg}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                            {ok && r.warnings.length > 0 && (
                              <ul className="mt-1 list-disc pl-4 text-[11px] text-amber-700">
                                {r.warnings.map((w, idx) => (
                                  <li key={idx}>{w.msg}</li>
                                ))}
                              </ul>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {step === "busy" && (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <p className="text-sm font-semibold text-zinc-800">Publishing {validRows.length} listing{validRows.length === 1 ? "" : "s"}…</p>
              <p className="mt-1 text-xs text-zinc-500">Please keep this window open.</p>
            </div>
          )}

          {step === "done" && (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-xl">
                ✅
              </div>
              <p className="mt-3 text-base font-extrabold text-zinc-900">
                {publishedCount} listing{publishedCount === 1 ? "" : "s"} published
              </p>
              <p className="mt-1 max-w-sm text-sm text-zinc-500">
                Your Tonlists Direct products are now live. You can edit or remove any of them from My ads.
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200 px-5 py-4">
          <p className="text-[11px] text-zinc-500">
            Prices are in Naira (₦). Commas and ₦ symbols are stripped automatically.
          </p>
          <div className="flex items-center gap-2">
            {step !== "done" ? (
              <button
                type="button"
                onClick={onClose}
                disabled={publishing}
                className="btn btn-ghost px-4 py-2.5 text-xs disabled:opacity-50"
              >
                Cancel
              </button>
            ) : null}
            {step === "preview" && (
              <button
                type="button"
                onClick={publish}
                disabled={publishing || validRows.length === 0}
                className="btn btn-primary px-4 py-2.5 text-xs disabled:opacity-50"
              >
                Publish {validRows.length} listing{validRows.length === 1 ? "" : "s"}
              </button>
            )}
            {step === "done" && (
              <button
                type="button"
                onClick={onClose}
                className="btn btn-primary px-4 py-2.5 text-xs"
              >
                Done
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return createPortal(modal, document.body);
}
