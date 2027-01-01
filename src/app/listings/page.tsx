import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { supabase } from "@/lib/supabase";
import {
  fetchSubcategories,
  isPropertyCategory,
  loadPublicCatalog,
  type CatalogCategory,
} from "@/lib/catalog";
import { computePriceStats, formatNaira, formatPrice } from "@/lib/listings";
import { attachSellers } from "@/lib/sellers";
import { stateSearchTerm } from "@/lib/locations";
import BannerSlot from "@/components/BannerSlot";
import BuyForMeCallout from "@/components/BuyForMeCallout";
import ListingCard from "@/components/ListingCard";
import FilterForm, { SORT_OPTIONS } from "@/components/FilterForm";

export const PAGE_SIZE = 24;

export const metadata = {
  title: "Browse Ads",
  description:
    "Search free classified ads by keyword, category, location and price. Sort by newest or price.",
};

export type ListingQuery = {
  category?: string;
  /** RUN-25 — subcategory pill filter (only ever set with a category). */
  sub?: string;
  /** RUN-31 — level-3 pill filter (only ever set with a sub). */
  sub2?: string;
  q?: string;
  location?: string;
  state?: string;
  city?: string;
  condition?: string;
  purpose?: string;
  /** 0026 — "swap" | "sale": the Swap-only / For-sale deal filter. */
  deal?: string;
  /** Browse batch — seller-trust filters ("1" when the box is ticked). */
  direct?: string;
  verified?: string;
  sort?: string;
  min?: string;
  max?: string;
  page?: number;
};

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function buildHref(overrides: Partial<ListingQuery>): string {
  const params = new URLSearchParams();
  const merged = { ...overrides };
  // drop undefined so URL stays clean
  for (const [k, v] of Object.entries(merged)) {
    if (v === undefined || v === "" || v === null) delete (merged as Record<string, unknown>)[k];
  }
  const m = merged as Record<string, string | number | undefined>;
  if (m.q) params.set("q", String(m.q));
  if (m.category) params.set("category", String(m.category));
  if (m.sub) params.set("sub", String(m.sub));
  if (m.sub2) params.set("sub2", String(m.sub2));
  if (m.location) params.set("location", String(m.location));
  if (m.state) params.set("state", String(m.state));
  if (m.city) params.set("city", String(m.city));
  if (m.condition) params.set("condition", String(m.condition));
  if (m.purpose) params.set("purpose", String(m.purpose));
  if (m.deal) params.set("deal", String(m.deal));
  if (m.direct) params.set("direct", String(m.direct));
  if (m.verified) params.set("verified", String(m.verified));
  if (m.sort && m.sort !== "newest") params.set("sort", String(m.sort));
  if (m.min) params.set("min", String(m.min));
  if (m.max) params.set("max", String(m.max));
  const pageNum = Number(m.page ?? 1);
  if (pageNum > 1) params.set("page", String(pageNum));
  const s = params.toString();
  return s ? `/listings?${s}` : "/listings";
}

function FilterChips({
  query,
  categories,
  subs,
  subs2,
}: {
  query: ListingQuery;
  categories: CatalogCategory[];
  /** RUN-25 — the chosen category's subcategories (empty = no pills). */
  subs: string[];
  /** RUN-31 — the chosen subcategory's children (empty = no third row). */
  subs2: string[];
}) {
  const { category, sub, sub2 } = query;
  return (
    <>
      <div className="no-scrollbar mt-4 flex gap-2 overflow-x-auto pb-1">
        <Link
          href={buildHref({ category: undefined })}
          className={`chip shrink-0 ${!category ? "chip-active" : ""}`}
        >
          All
        </Link>
        {categories.map((c) => (
          <Link
            key={c.id}
            href={buildHref({ category: c.name, page: 1 })}
            className={`chip shrink-0 ${category === c.name ? "chip-active" : ""}`}
          >
            {c.name}
          </Link>
        ))}
      </div>
      {/* RUN-25 — second row: subcategory pills for the chosen category.
          "All" clears just the sub (the category stays put). Renders even
          when the category has no rows yet (Real Estate), so the "All"
          pill is always there to jump back. */}
      {category && (
        <div className="no-scrollbar mt-2 flex gap-2 overflow-x-auto pb-1">
          <Link
            href={buildHref({ category, sub: undefined, page: 1 })}
            className={`chip shrink-0 ${!sub ? "chip-active" : ""}`}
          >
            All {category}
          </Link>
          {subs.map((s) => (
            <Link
              key={s}
              href={buildHref({ category, sub: s, page: 1 })}
              className={`chip shrink-0 ${sub === s ? "chip-active" : ""}`}
            >
              {s}
            </Link>
          ))}
        </div>
      )}
      {/* RUN-31 — third row: the chosen subcategory's children (level 3),
          only rendered when there are any (Kids → Boys/Girls/…). "All"
          clears just the level-3 pick; picking another level-2 pill
          already drops it (the href is built fresh from overrides). */}
      {category && sub && subs2.length > 0 && (
        <div className="no-scrollbar mt-2 flex gap-2 overflow-x-auto pb-1">
          <Link
            href={buildHref({ category, sub, page: 1 })}
            className={`chip shrink-0 ${!sub2 ? "chip-active" : ""}`}
          >
            All {sub}
          </Link>
          {subs2.map((s) => (
            <Link
              key={s}
              href={buildHref({ category, sub, sub2: s, page: 1 })}
              className={`chip shrink-0 ${sub2 === s ? "chip-active" : ""}`}
            >
              {s}
            </Link>
          ))}
        </div>
      )}
    </>
  );
}

function ActiveFilters({ query }: { query: ListingQuery }) {
  const {
    q,
    category,
    sub,
    sub2,
    location,
    state,
    city,
    condition,
    purpose,
    deal,
    direct,
    verified,
    sort,
    min,
    max,
  } = query;

  const chips: { key: string; label: string; clear: Partial<ListingQuery> }[] =
    [];

  if (q) chips.push({ key: "q", label: `“${q}”`, clear: { q: undefined } });
  if (category)
    chips.push({ key: "category", label: category, clear: { category: undefined } });
  // RUN-25 — clearing the sub keeps the category (chips clear one by
  // one); RUN-31 — the level-3 pick dies with its level-2 parent.
  if (sub)
    chips.push({ key: "sub", label: sub, clear: { sub: undefined, sub2: undefined } });
  if (sub2) chips.push({ key: "sub2", label: sub2, clear: { sub2: undefined } });
  if (location)
    chips.push({ key: "location", label: `Near ${location}`, clear: { location: undefined } });
  if (state)
    chips.push({ key: "state", label: state, clear: { state: undefined } });
  if (city)
    chips.push({ key: "city", label: city, clear: { city: undefined } });
  if (condition)
    chips.push({
      key: "condition",
      // 0026 — three conditions; old "new"/"used" rows are relabelled by RUN-19
      label:
        condition === "brand_new"
          ? "Brand New"
          : condition === "foreign_used"
            ? "Foreign Used"
            : condition === "locally_used"
              ? "Locally Used"
              : condition === "new"
                ? "New"
                : "Used",
      clear: { condition: undefined },
    });
  if (purpose)
    chips.push({
      key: "purpose",
      label: purpose === "sale" ? "For Sale" : "For Rent",
      clear: { purpose: undefined },
    });
  if (deal === "swap")
    chips.push({ key: "deal", label: "Swap only", clear: { deal: undefined } });
  if (deal === "sale")
    chips.push({ key: "deal", label: "For sale", clear: { deal: undefined } });
  // Browse batch — seller-trust filters
  if (direct)
    chips.push({ key: "direct", label: "✅ Tonlists Direct", clear: { direct: undefined } });
  if (verified)
    chips.push({ key: "verified", label: "✓ Verified sellers", clear: { verified: undefined } });
  if (min && !Number.isNaN(Number(min)))
    chips.push({
      key: "min",
      // A bound is a number, not an asking price — never "Min Free".
      label: `Min ${formatNaira(Number(min))}`,
      clear: { min: undefined },
    });
  if (max && !Number.isNaN(Number(max)))
    chips.push({
      key: "max",
      label: `Max ${formatNaira(Number(max))}`,
      clear: { max: undefined },
    });
  if (sort && sort !== "newest")
    chips.push({
      key: "sort",
      label: SORT_OPTIONS.find((o) => o.value === sort)?.label ?? sort,
      clear: { sort: undefined },
    });

  if (chips.length === 0) return null;

  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <span className="text-xs font-medium text-zinc-500">Active:</span>
      {chips.map((c) => (
        <Link
          key={c.key}
          href={buildHref({ ...query, ...c.clear, page: 1 })}
          aria-label={`Remove filter ${c.label}`}
          className="chip border-emerald-200 bg-emerald-50 text-emerald-800 hover:border-emerald-400"
        >
          {c.label} <span aria-hidden>×</span>
        </Link>
      ))}
      <Link
        href="/listings"
        className="text-xs font-semibold text-emerald-700 hover:underline"
      >
        Clear all
      </Link>
    </div>
  );
}

async function Results({
  query,
  categories,
}: {
  query: ListingQuery;
  categories: CatalogCategory[];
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
    sort,
    min,
    max,
    page = 1,
  } = query;

  // Search-bar area intelligence: "near unilag" (or just "unilag" /
  // "yaba") surfaces posts related to, or close to, the area. The
  // query's words match landmark names/hints, the hint's area segments
  // ("Akoka", "Yaba" …) widen the location match, and any tagged ads
  // join in. Only runs when q is set; a missing landmarks table just
  // skips the branch (and the plain title/description match still works).
  const extraClauses: string[] = [];
  if (q) {
    const STOP = new Set([
      "the", "for", "near", "around", "close", "into", "from", "with",
      "that", "this", "over", "under",
    ]);
    const tokens = q
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 3 && !STOP.has(t));

    if (tokens.length > 0) {
      const { data: lmHits } = await supabase
        .from("landmarks")
        .select("id, name, hint")
        .eq("active", true)
        .or(tokens.map((t) => `name.ilike.%${t}%,hint.ilike.%${t}%`).join(","))
        .limit(10);

      if (lmHits && lmHits.length > 0) {
        for (const lm of lmHits) {
          for (const seg of lm.hint ? lm.hint.split("—") : []) {
            const word = seg.trim();
            if (word) extraClauses.push(`location.ilike."%${word}%"`);
          }
        }
        const { data: tagged } = await supabase
          .from("listing_landmarks")
          .select("listing_id")
          .in("landmark_id", lmHits.map((l) => l.id));
        const ids = [...new Set((tagged ?? []).map((t) => t.listing_id))];
        if (ids.length > 0) extraClauses.push(`id.in.(${ids.join(",")})`);
      }
    }
  }

  // Browse batch — seller-trust filters. listings.user_id has no FK to
  // profiles, so resolve the matching ids first, then filter on them
  // (AND-combined with everything else; count and pagination stay exact).
  // Pre-RUN-24 a missing column drops just that half of the filter.
  let trustIds: string[] | null = null;
  if (direct || verified) {
    const wantVerified = Boolean(verified);
    let wantDirect = Boolean(direct);
    const lookup = () => {
      let b = supabase.from("profiles").select("id");
      if (wantDirect) b = b.eq("is_official_store", true);
      if (wantVerified) b = b.eq("verified", true);
      return b;
    };
    let res = await lookup();
    if (res.error && wantDirect && /is_official_store/i.test(res.error.message)) {
      wantDirect = false; // RUN-24 not applied yet — keep the verified half
      res = await lookup();
    }
    if (!res.error) trustIds = (res.data ?? []).map((r) => r.id);
    // any other profiles failure degrades to "no trust filter" (page works)
  }

  // Built up to five times: the sub filter needs RUN-25, the deal
  // filter RUN-19, and the live-boost ordering only exists once RUN-9
  // (0016, featured) and RUN-11 (0018, top ad) have run — a missing
  // column drops that one level instead of failing the page.
  async function runQuery(
    ranks: number,
    withDeal: boolean,
    withSub: boolean,
    withSub2: boolean,
  ) {
    let builder = supabase
      .from("listings")
      .select("*", { count: "exact" })
      .eq("status", "active");

    if (category) builder = builder.eq("category", category);
    // RUN-25 — the sub pill; before it runs the column doesn't exist and
    // the caller retries with withSub=false instead of erroring the page.
    if (withSub && sub) builder = builder.eq("subcategory", sub);
    // RUN-31 — the level-3 pill; same story, retried with withSub2=false.
    if (withSub2 && sub2) builder = builder.eq("sub_subcategory", sub2);
    if (q) {
      // Title/description AND the location itself — typing "yaba" finds
      // ads in Yaba even when the words aren't in the title — plus the
      // landmark area words resolved above.
      builder = builder.or(
        [
          `title.ilike.%${q}%`,
          `description.ilike.%${q}%`,
          `location.ilike."%${q}%"`,
          ...extraClauses,
        ].join(","),
      );
    }
    if (location) builder = builder.ilike("location", `%${location}%`);
    // Region names may carry a parenthetical the location text doesn't
    // ("FCT (Abuja)" vs "Abuja, FCT") — match on the base name.
    if (state) builder = builder.ilike("location", `%${stateSearchTerm(state)}%`);
    if (city) builder = builder.ilike("location", `%${city}%`);
    if (
      condition === "brand_new" ||
      condition === "foreign_used" ||
      condition === "locally_used" ||
      condition === "new" || // legacy values, until RUN-19 relabels them
      condition === "used"
    ) {
      builder = builder.eq("condition", condition);
    }
    if (
      category &&
      isPropertyCategory(categories, category) &&
      (purpose === "sale" || purpose === "rent")
    ) {
      builder = builder.eq("purpose", purpose);
    }
    // 0026 — deal filter; before RUN-19 the column doesn't exist, and the
    // caller retries with withDeal=false instead of erroring the page.
    if (withDeal && (deal === "swap" || deal === "sale")) {
      builder = builder.eq("deal_type", deal);
    }
    if (min && !Number.isNaN(Number(min))) builder = builder.gte("price", Number(min));
    if (max && !Number.isNaN(Number(max))) builder = builder.lte("price", Number(max));
    // Browse batch — trust ids; a dummy uuid keeps count/pagination
    // exact when nobody matches ("0 ads found" + the callout).
    if (trustIds) {
      builder = builder.in(
        "user_id",
        trustIds.length > 0 ? trustIds : ["00000000-0000-0000-0000-000000000000"],
      );
    }

    if (sort === "price-asc")
      builder = builder.order("price", { ascending: true, nullsFirst: false });
    else if (sort === "price-desc")
      // Swap ads have no price — keep them at the END of both price sorts.
      builder = builder.order("price", { ascending: false, nullsFirst: false });
    else {
      // Default sort: live boosts on top (Featured > Top Ad), then newest.
      if (ranks >= 1) {
        builder = builder.order("listings_featured_rank", { ascending: false });
      }
      if (ranks >= 2) {
        builder = builder.order("listings_top_rank", { ascending: false });
      }
      builder = builder.order("created_at", { ascending: false });
    }

    const from = (page - 1) * PAGE_SIZE;
    return builder.range(from, from + PAGE_SIZE - 1);
  }

  let useDeal = true;
  let useSub = Boolean(sub);
  let useSub2 = Boolean(sub2);
  let result = await runQuery(2, useDeal, useSub, useSub2);
  if (result.error && /sub_subcategory/.test(result.error.message)) {
    useSub2 = false; // RUN-31 not applied yet — drop the level-3 filter
    result = await runQuery(2, useDeal, useSub, useSub2);
  }
  if (result.error && /subcategory/.test(result.error.message)) {
    useSub = false; // RUN-25 not applied yet — drop the sub filter
    useSub2 = false;
    result = await runQuery(2, useDeal, useSub, useSub2);
  }
  if (result.error && /deal_type/.test(result.error.message)) {
    useDeal = false; // RUN-19 not applied yet — drop the deal filter
    result = await runQuery(2, useDeal, useSub, useSub2);
  }
  if (result.error && /listings_top_rank/i.test(result.error.message)) {
    result = await runQuery(1, useDeal, useSub, useSub2); // 0018 not run yet
  }
  if (result.error && /listings_featured_rank/i.test(result.error.message)) {
    result = await runQuery(0, useDeal, useSub, useSub2); // 0016 not run yet
  }
  const { data: listings, error, count } = result;

  if (error) {
    return (
      <div className="mt-6 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
        Could not load listings: {error.message}
      </div>
    );
  }

  const total = count ?? 0;
  const shown = listings?.length ?? 0;
  const hasMore = page * PAGE_SIZE < total;

  // Jiji-style card trust line (✓ Verified · tenure) — one profiles
  // lookup for the whole page of cards (src/lib/sellers.ts).
  await attachSellers(listings ?? []);

  if (total === 0) {
    return (
      <>
        <div className="mt-6 rounded-2xl border border-dashed border-zinc-300 bg-white p-12 text-center">
          <p className="text-4xl">🛒</p>
          <p className="mt-3 text-base font-semibold">No ads match your search</p>
          <p className="mt-1 text-sm text-zinc-600">
            Try different words or filters — or{" "}
            <Link href="/post" className="font-medium text-emerald-700 hover:underline">
              post a free ad
            </Link>
            .
          </p>
          <Link href="/listings" className="btn btn-ghost mt-5 py-2.5 text-xs">
            Clear filters
          </Link>
        </div>
        {/* Browse batch — sourcing callout whenever nothing matches */}
        <div className="mt-4">
          <BuyForMeCallout />
        </div>
      </>
    );
  }

  return (
    <>
      <p className="mt-5 text-sm text-zinc-500">
        <span className="font-semibold text-zinc-800">{total}</span> ad
        {total === 1 ? "" : "s"} found
        {shown < total && ` · showing ${shown}`}
      </p>

      {/* Category sponsor banner (0018) — nothing renders when none is live */}
      <div className="mt-3">
        <BannerSlot placement="category" category={category ?? null} />
      </div>

      <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {listings?.map((listing) => (
          <ListingCard key={listing.id} listing={listing} />
        ))}
      </div>

      {(page > 1 || hasMore) && (
        <div className="mt-6 flex items-center justify-center gap-3">
          {page > 1 && (
            <Link
              href={buildHref({ ...query, page: page - 1 })}
              className="btn btn-ghost py-2.5 text-xs"
            >
              ← Previous
            </Link>
          )}
          <span className="text-sm text-zinc-500">Page {page}</span>
          {hasMore && (
            <Link
              href={buildHref({ ...query, page: page + 1 })}
              className="btn btn-primary py-2.5 text-xs"
            >
              Next →
            </Link>
          )}
        </div>
      )}

      {/* Browse batch — Buy For Me callout under the grid */}
      <div className="mt-8">
        <BuyForMeCallout />
      </div>
    </>
  );
}

/**
 * Price guide shown when a category is selected: min / median / max of the
 * prices the filters actually return, so shoppers get a feel for the market
 * before scrolling. Computed in JS — the dataset per category is small.
 */
async function PriceGuide({ query }: { query: ListingQuery }) {
  await connection(); // fresh prices on every request

  const { category, state, city } = query;
  if (!category) return null;

  let builder = supabase
    .from("listings")
    .select("price")
    .eq("status", "active")
    .eq("category", category)
    .not("price", "is", null);
  if (state) builder = builder.ilike("location", `%${stateSearchTerm(state)}%`);
  if (city) builder = builder.ilike("location", `%${city}%`);

  const { data } = await builder;
  // Shared with an ad page's market-price line (Wave 2): null until
  // there's a spread — one price isn't a "guide".
  const stats = computePriceStats((data ?? []).map((r) => Number(r.price)));
  if (!stats) return null;

  const { min, max, median, count } = stats;
  const span = max - min;
  const medianPos = span === 0 ? 50 : ((median - min) / span) * 100;

  return (
    <div className="mt-4 rounded-2xl border border-zinc-200 bg-white p-4">
      <p className="text-xs font-semibold uppercase tracking-widest text-zinc-500">
        Price guide · {category}
      </p>
      <div className="mt-3 flex items-center gap-3 text-xs font-semibold text-zinc-700 sm:text-sm">
        <span className="shrink-0">{formatPrice(min)}</span>
        <span className="relative h-2.5 flex-1 rounded-full bg-gradient-to-r from-emerald-200 via-emerald-400 to-emerald-600">
          <span
            aria-hidden
            className="absolute top-1/2 h-4 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-sm border border-white bg-zinc-900"
            style={{ left: `${medianPos}%` }}
          />
        </span>
        <span className="shrink-0">{formatPrice(max)}</span>
      </div>
      <p className="mt-2 text-xs text-zinc-500">
        Median{" "}
        <span className="font-semibold text-zinc-700">{formatPrice(median)}</span>{" "}
        across {count} ad{count === 1 ? "" : "s"}
        {state ? ` in ${state}` : ""}
        {city ? `, ${city}` : ""}
      </p>
    </div>
  );
}

function PriceGuideFallback() {
  return (
    <div className="mt-4 h-24 animate-pulse rounded-2xl border border-zinc-200 bg-white" />
  );
}

function ResultsFallback() {
  return (
    <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
      {Array.from({ length: 8 }).map((_, i) => (
        <div
          key={i}
          className="h-60 animate-pulse rounded-2xl border border-zinc-200 bg-white"
        />
      ))}
    </div>
  );
}

/** Shared advanced-filter form lives in src/components/FilterForm.tsx
 *  (client component — the city dropdown filters by the chosen state). */

function SearchHeader({
  query,
  categories,
  subs,
  subs2,
}: {
  query: ListingQuery;
  categories: CatalogCategory[];
  subs: string[];
  subs2: string[];
}) {
  const { category, sub, sub2, q, location, state, city, condition, purpose, deal, direct, verified, sort = "newest", min, max } = query;

  return (
    <>
      <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
        {category ? category : q ? `Search: “${q}”` : "All listings"}
      </h1>
      <p className="mt-1 text-sm text-zinc-500">
        Find great deals from sellers across Nigeria.
      </p>

      {/* Keyword search */}
      <form
        method="GET"
        action="/listings"
        className="mt-4 flex items-center gap-2 rounded-full border border-zinc-200 bg-white p-1.5 shadow-sm transition focus-within:border-emerald-500 focus-within:ring-4 focus-within:ring-emerald-500/10"
      >
        <svg
          aria-hidden
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          className="ml-3 shrink-0 text-zinc-400"
        >
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <input
          type="search"
          name="q"
          defaultValue={q ?? ""}
          placeholder="Search ads…"
          className="min-w-0 flex-1 bg-transparent px-1 py-2 text-sm outline-none placeholder:text-zinc-400"
        />
        {category && <input type="hidden" name="category" value={category} />}
        {sub && <input type="hidden" name="sub" value={sub} />}
        {sub2 && <input type="hidden" name="sub2" value={sub2} />}
        {location && <input type="hidden" name="location" value={location} />}
        {state && <input type="hidden" name="state" value={state} />}
        {city && <input type="hidden" name="city" value={city} />}
        {condition && <input type="hidden" name="condition" value={condition} />}
        {purpose && <input type="hidden" name="purpose" value={purpose} />}
        {deal && <input type="hidden" name="deal" value={deal} />}
        {direct && <input type="hidden" name="direct" value={direct} />}
        {verified && <input type="hidden" name="verified" value={verified} />}
        {sort !== "newest" && <input type="hidden" name="sort" value={sort} />}
        {min && <input type="hidden" name="min" value={min} />}
        {max && <input type="hidden" name="max" value={max} />}
        <button type="submit" className="btn btn-primary px-5 py-2.5">
          Search
        </button>
      </form>

      <FilterChips query={query} categories={categories} subs={subs} subs2={subs2} />
      <ActiveFilters query={query} />
    </>
  );
}

function PageFallback() {
  return (
    <div className="grid gap-6 md:grid-cols-[250px_minmax(0,1fr)]">
      <div className="hidden md:block">
        <div className="h-96 animate-pulse rounded-2xl border border-zinc-200 bg-white" />
      </div>
      <div className="flex flex-col gap-4">
        <div className="h-8 w-48 animate-pulse rounded bg-zinc-200" />
        <div className="h-11 w-full animate-pulse rounded-full bg-zinc-200" />
        <div className="flex gap-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-7 w-20 animate-pulse rounded-full bg-zinc-200" />
          ))}
        </div>
        <ResultsFallback />
      </div>
    </div>
  );
}

async function ListingsShell({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;

  const query: ListingQuery = {
    category: first(params.category),
    sub: first(params.sub),
    sub2: first(params.sub2),
    q: first(params.q),
    location: first(params.location),
    state: first(params.state),
    city: first(params.city),
    condition: first(params.condition),
    purpose: first(params.purpose),
    deal: first(params.deal),
    direct: first(params.direct),
    verified: first(params.verified),
    sort: first(params.sort),
    min: first(params.min),
    max: first(params.max),
    page: Math.max(1, Number(first(params.page)) || 1),
  };

  const { categories, states, cities } = await loadPublicCatalog();
  // RUN-25 — the sub pill row only renders for a category that has rows.
  const subs = query.category ? await fetchSubcategories(query.category) : [];
  // RUN-31 — the third pill row renders only for a sub that has children.
  const subs2 =
    query.category && query.sub
      ? await fetchSubcategories(query.category, query.sub)
      : [];

  return (
    <div className="grid gap-6 md:grid-cols-[250px_minmax(0,1fr)]">
      {/* Desktop filter sidebar */}
      <aside className="hidden md:block">
        <div className="card sticky top-20 p-4">
          <FilterForm query={query} categories={categories} states={states} cities={cities} />
        </div>
      </aside>

      <div className="min-w-0">
        <SearchHeader query={query} categories={categories} subs={subs} subs2={subs2} />

        {/* Mobile filter sheet (collapsible) */}
        <details className="group mt-4 md:hidden">
          <summary className="btn btn-ghost w-full cursor-pointer list-none py-2.5 [&::-webkit-details-marker]:hidden">
            ⚙️ Filters &amp; sort
          </summary>
          <div className="card mt-2 p-4">
            <FilterForm query={query} categories={categories} states={states} cities={cities} />
          </div>
        </details>

        {query.category && (
          <Suspense fallback={<PriceGuideFallback />}>
            <PriceGuide query={query} />
          </Suspense>
        )}

        <Suspense fallback={<ResultsFallback />}>
          <Results query={query} categories={categories} />
        </Suspense>
      </div>
    </div>
  );
}

export default async function ListingsPage(props: PageProps<"/listings">) {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8">
      <Suspense fallback={<PageFallback />}>
        <ListingsShell searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}
