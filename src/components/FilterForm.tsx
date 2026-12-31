"use client";

import { useState } from "react";
import Link from "next/link";
import {
  isPropertyCategory,
  type CatalogCategory,
  type CatalogCity,
} from "@/lib/catalog";

export const SORT_OPTIONS = [
  { value: "newest", label: "Newest first" },
  { value: "price-asc", label: "Price: low → high" },
  { value: "price-desc", label: "Price: high → low" },
];

// Mirrors ListingQuery in the listings page — keep in sync.
type FormQuery = {
  category?: string;
  /** RUN-25 — subcategory filter rides along with the category. */
  sub?: string;
  /** RUN-31 — level-3 filter rides along with the sub. */
  sub2?: string;
  q?: string;
  location?: string;
  state?: string;
  city?: string;
  condition?: string;
  purpose?: string;
  deal?: string;
  /** Browse batch — seller-trust checkboxes (value "1" when ticked). */
  direct?: string;
  verified?: string;
  sort?: string;
  min?: string;
  max?: string;
  page?: number;
};

/**
 * Shared advanced-filter form: rendered in the desktop sidebar and the
 * mobile sheet. The city field is a dropdown of the selected state's
 * seeded cities (migration 0014); "Other (type it in)" — or a city that
 * arrived in a shared URL but isn't in the seed — falls back to a text box.
 */
export default function FilterForm({
  query,
  categories,
  states,
  cities,
}: {
  query: FormQuery;
  categories: CatalogCategory[];
  states: string[];
  cities: CatalogCity[];
}) {
  const {
    category,
    sub,
    sub2,
    q,
    location,
    state,
    city,
    condition,
    purpose,
    deal,
    direct,
    verified,
    sort = "newest",
    min,
    max,
  } = query;
  const isRealEstate = !!category && isPropertyCategory(categories, category);

  const [stateSel, setStateSel] = useState(state ?? "");
  // Typed-in mode is the default when the URL's city isn't in the seed,
  // so a shared link keeps filtering instead of silently dropping city.
  const [useText, setUseText] = useState(
    !!city && !cities.some((c) => c.name === city),
  );
  const [cityVal, setCityVal] = useState(city ?? "");

  const inGroup = (st: string, name: string) =>
    cities.some((c) => c.state === st && c.name === name);
  // Without a state chosen, group every city under its state.
  const groupStates = stateSel ? [stateSel] : states;
  const cityGroups = groupStates
    .map((st) => ({ st, list: cities.filter((c) => c.state === st) }))
    .filter((g) => g.list.length > 0);

  const cityInGroup =
    cityVal !== "" && cityGroups.some((g) => g.list.some((c) => c.name === cityVal));
  const showTextInput = useText || (cityVal !== "" && !cityInGroup);

  return (
    <form method="GET" action="/listings" className="flex flex-col gap-3">
      {q && <input type="hidden" name="q" value={q} />}
      {category && <input type="hidden" name="category" value={category} />}
      {sub && <input type="hidden" name="sub" value={sub} />}
      {sub2 && <input type="hidden" name="sub2" value={sub2} />}
      {location && <input type="hidden" name="location" value={location} />}

      <p className="text-sm font-bold text-zinc-900">Filters</p>

      <label className="text-xs font-medium text-zinc-600">
        State
        <select
          name="state"
          value={stateSel}
          onChange={(e) => {
            const next = e.target.value;
            setStateSel(next);
            // A list-picked city from the old state doesn't apply here;
            // a typed-in town survives (it may exist in any state).
            if (!useText && cityVal && next && !inGroup(next, cityVal)) {
              setCityVal("");
            }
          }}
          className="field mt-1"
        >
          <option value="">All states</option>
          {states.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </label>

      <label className="text-xs font-medium text-zinc-600">
        City
        {showTextInput ? (
          <input
            type="text"
            name="city"
            value={cityVal}
            onChange={(e) => setCityVal(e.target.value)}
            placeholder="e.g. Ikeja"
            className="field mt-1"
          />
        ) : (
          <select
            name="city"
            value={cityInGroup ? cityVal : ""}
            onChange={(e) => {
              if (e.target.value === "__other__") {
                setUseText(true);
                setCityVal("");
              } else {
                setCityVal(e.target.value);
              }
            }}
            className="field mt-1"
          >
            <option value="">All cities</option>
            {cityGroups.map((g) =>
              g.list.length > 1 && !stateSel ? (
                <optgroup key={g.st} label={g.st}>
                  {g.list.map((c) => (
                    <option key={`${g.st}-${c.name}`} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </optgroup>
              ) : (
                g.list.map((c) => (
                  <option key={`${g.st}-${c.name}`} value={c.name}>
                    {c.name}
                  </option>
                ))
              ),
            )}
            <option value="__other__">Other (type it in)…</option>
          </select>
        )}
        {showTextInput && cityGroups.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setUseText(false);
              setCityVal("");
            }}
            className="mt-1 block text-left text-[11px] font-semibold text-emerald-700 hover:underline"
          >
            ← Choose from the list instead
          </button>
        )}
      </label>

      <label className="text-xs font-medium text-zinc-600">
        Condition
        <select name="condition" defaultValue={condition ?? ""} className="field mt-1">
          <option value="">Any</option>
          <option value="brand_new">Brand New</option>
          <option value="foreign_used">Foreign Used</option>
          <option value="locally_used">Locally Used</option>
        </select>
      </label>

      {/* 0026 — Sell vs Swap deals */}
      <label className="text-xs font-medium text-zinc-600">
        Deal type
        <select name="deal" defaultValue={deal ?? ""} className="field mt-1">
          <option value="">Any</option>
          <option value="sale">For sale</option>
          <option value="swap">Swap only</option>
        </select>
      </label>

      {/* Browse batch — seller-trust filters (Tony's spec: below Deal type) */}
      <div className="flex flex-col gap-2">
        <span className="text-xs font-medium text-zinc-600">Seller trust</span>
        <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-zinc-700">
          <input
            type="checkbox"
            name="direct"
            value="1"
            defaultChecked={!!direct}
            className="h-4 w-4 rounded border-zinc-300 text-emerald-600 focus:ring-emerald-500"
          />
          ✅ Tonlists Direct only
        </label>
        <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-zinc-700">
          <input
            type="checkbox"
            name="verified"
            value="1"
            defaultChecked={!!verified}
            className="h-4 w-4 rounded border-zinc-300 text-emerald-600 focus:ring-emerald-500"
          />
          ✓ Verified sellers only
        </label>
      </div>

      {isRealEstate && (
        <label className="text-xs font-medium text-zinc-600">
          Purpose
          <select name="purpose" defaultValue={purpose ?? ""} className="field mt-1">
            <option value="">Any</option>
            <option value="sale">For Sale</option>
            <option value="rent">For Rent</option>
          </select>
        </label>
      )}

      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs font-medium text-zinc-600">
          Min price (₦)
          <input
            type="number"
            name="min"
            min={0}
            defaultValue={min ?? ""}
            placeholder="0"
            className="field mt-1"
          />
        </label>
        <label className="text-xs font-medium text-zinc-600">
          Max price (₦)
          <input
            type="number"
            name="max"
            min={0}
            defaultValue={max ?? ""}
            placeholder="Any"
            className="field mt-1"
          />
        </label>
      </div>

      <label className="text-xs font-medium text-zinc-600">
        Sort by
        <select name="sort" defaultValue={sort} className="field mt-1">
          {SORT_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>

      <div className="mt-1 flex gap-2">
        <button type="submit" className="btn btn-primary flex-1 py-2.5 text-xs">
          Apply filters
        </button>
        <Link href="/listings" className="btn btn-ghost py-2.5 text-xs">
          Reset
        </Link>
      </div>
    </form>
  );
}
