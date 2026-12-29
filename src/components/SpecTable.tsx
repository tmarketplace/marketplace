"use client";

import { useState } from "react";

/**
 * The ad page's Specifications table (Wave 2, Jiji parity): label /
 * value rows, clamped at 6 with a Show more toggle. Purely presentational —
 * the server already filtered to rows that have a value.
 */
export default function SpecTable({ rows }: { rows: { label: string; value: string }[] }) {
  const [open, setOpen] = useState(false);
  if (rows.length === 0) return null;
  const shown = open ? rows : rows.slice(0, 6);

  return (
    <div className="card p-4">
      <h2 className="text-sm font-semibold text-zinc-900">Specifications</h2>
      <dl className="mt-2 divide-y divide-zinc-100">
        {shown.map((row) => (
          <div key={row.label} className="flex gap-4 py-2 text-sm">
            <dt className="w-36 shrink-0 text-zinc-500">{row.label}</dt>
            <dd className="min-w-0 font-medium text-zinc-800">{row.value}</dd>
          </div>
        ))}
      </dl>
      {rows.length > 6 && (
        <button
          type="button"
          onClick={() => setOpen(!open)}
          className="mt-2 text-xs font-semibold text-emerald-700 hover:underline"
        >
          {open ? "Show less" : `Show more (${rows.length - 6} more)`}
        </button>
      )}
    </div>
  );
}
