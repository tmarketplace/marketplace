import { Suspense } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import {
  isPropertyCategory,
  loadPublicCatalog,
  type CatalogCategory,
} from "@/lib/catalog";
import ListingCard from "@/components/ListingCard";

export const PAGE_SIZE = 24;

export const metadata = {
  title: "Browse Ads",
  description:
    "Search free classified ads by keyword, category, location and price. Sort by newest or price.",
};

export type ListingQuery = {
  category?: string;
  q?: string;
  location?: string;
  state?: string;
  city?: string;
  condition?: string;
  purpose?: string;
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
  if (m.location) params.set("location", String(m.location));
  if (m.state) params.set("state", String(m.state));
  if (m.city) params.set("city", String(m.city));
  if (m.condition) params.set("condition", String(m.condition));
  if (m.purpose) params.set("purpose", String(m.purpose));
  if (m.sort && m.sort !== "newest") params.set("sort", String(m.sort));
  if (m.min) params.set("min", String(m.min));
  if (m.max) params.set("max", String(m.max));
  const pageNum = Number(m.page ?? 1);
  if (pageNum > 1) params.set("page", String(pageNum));
  const s = params.toString();
  return s ? `/listings?${s}` : "/listings";
}

function FilterChips({
  category,
  categories,
}: {
  category?: string;
  categories: CatalogCategory[];
}) {
  return (
    <div className="mt-4 flex flex-wrap gap-2">
      <Link
        href={buildHref({ category: undefined })}
        className={`rounded-full px-3 py-1.5 text-xs font-medium ${
          !category
            ? "bg-emerald-600 text-white"
            : "bg-white border border-zinc-200 text-zinc-700 hover:border-emerald-600"
        }`}
      >
        All
      </Link>
      {categories.map((c) => (
        <Link
          key={c.id}
          href={buildHref({ category: c.name, page: 1 })}
          className={`rounded-full px-3 py-1.5 text-xs font-medium ${
            category === c.name
              ? "bg-emerald-600 text-white"
              : "bg-white border border-zinc-200 text-zinc-700 hover:border-emerald-600"
          }`}
        >
          {c.name}
        </Link>
      ))}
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
  const { category, q, location, state, city, condition, purpose, sort, min, max, page = 1 } = query;

  let builder = supabase
    .from("listings")
    .select("*", { count: "exact" })
    .eq("status", "active");

  if (category) builder = builder.eq("category", category);
  if (q) builder = builder.or(`title.ilike.%${q}%,description.ilike.%${q}%`);
  if (location) builder = builder.ilike("location", `%${location}%`);
  if (state) builder = builder.ilike("location", `%${state}%`);
  if (city) builder = builder.ilike("location", `%${city}%`);
  if (condition === "new" || condition === "used") {
    builder = builder.eq("condition", condition);
  }
  if (
    category &&
    isPropertyCategory(categories, category) &&
    (purpose === "sale" || purpose === "rent")
  ) {
    builder = builder.eq("purpose", purpose);
  }
  if (min && !Number.isNaN(Number(min))) builder = builder.gte("price", Number(min));
  if (max && !Number.isNaN(Number(max))) builder = builder.lte("price", Number(max));

  if (sort === "price-asc") builder = builder.order("price", { ascending: true });
  else if (sort === "price-desc") builder = builder.order("price", { ascending: false });
  else builder = builder.order("created_at", { ascending: false });

  const from = (page - 1) * PAGE_SIZE;
  const { data: listings, error, count } = await builder.range(from, from + PAGE_SIZE - 1);

  if (error) {
    return (
      <div className="mt-6 rounded-lg bg-red-50 border border-red-200 p-3 text-sm text-red-700">
        Could not load listings: {error.message}
      </div>
    );
  }

  const total = count ?? 0;
  const shown = listings?.length ?? 0;
  const hasMore = page * PAGE_SIZE < total;

  if (total === 0) {
    return (
      <div className="mt-10 rounded-lg border border-dashed border-zinc-300 bg-white p-10 text-center">
        <p className="text-4xl">🛒</p>
        <p className="mt-3 font-medium">No ads match your search</p>
        <p className="mt-1 text-sm text-zinc-600">
          Try different words or filters — or{" "}
          <Link href="/post" className="font-medium text-emerald-700">
            post a free ad
          </Link>
          .
        </p>
      </div>
    );
  }

  return (
    <>
      <p className="mt-6 text-sm text-zinc-500">
        {total} ad{total === 1 ? "" : "s"} found
        {shown < total && ` · showing ${shown}`}
      </p>

      <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {listings?.map((listing) => (
          <ListingCard key={listing.id} listing={listing} />
        ))}
      </div>

      {(page > 1 || hasMore) && (
        <div className="mt-8 flex items-center justify-center gap-3">
          {page > 1 && (
            <Link
              href={buildHref({ ...query, page: page - 1 })}
              className="rounded-full border border-zinc-300 bg-white px-5 py-2 text-sm font-medium hover:border-emerald-600"
            >
              ← Previous
            </Link>
          )}
          <span className="text-sm text-zinc-500">Page {page}</span>
          {hasMore && (
            <Link
              href={buildHref({ ...query, page: page + 1 })}
              className="rounded-full bg-emerald-600 px-5 py-2 text-sm font-medium text-white hover:bg-emerald-700"
            >
              Next →
            </Link>
          )}
        </div>
      )}
    </>
  );
}

function ResultsFallback() {
  return (
    <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
      {Array.from({ length: 8 }).map((_, i) => (
        <div
          key={i}
          className="h-52 animate-pulse rounded-lg border border-zinc-200 bg-white"
        />
      ))}
    </div>
  );
}

const SORT_OPTIONS = [
  { value: "newest", label: "Newest first" },
  { value: "price-asc", label: "Price: low → high" },
  { value: "price-desc", label: "Price: high → low" },
];

function SearchPanel({
  query,
  categories,
  states,
}: {
  query: ListingQuery;
  categories: CatalogCategory[];
  states: string[];
}) {
  const { category, q, location, state, city, condition, purpose, sort = "newest", min, max } = query;
  const isRealEstate = !!category && isPropertyCategory(categories, category);

  return (
    <>
      <h1 className="text-2xl font-bold">
        {category ? category : q ? `Search: “${q}”` : "All listings"}
      </h1>

      {/* Keyword search */}
      <form method="GET" action="/listings" className="mt-4 flex flex-col gap-3 sm:flex-row">
        <input
          type="search"
          name="q"
          defaultValue={q ?? ""}
          placeholder="Search ads…"
          className="flex-1 rounded-full border border-zinc-300 px-4 py-2 text-sm outline-none focus:border-emerald-600"
        />
        {category && <input type="hidden" name="category" value={category} />}
        {location && <input type="hidden" name="location" value={location} />}
        {state && <input type="hidden" name="state" value={state} />}
        {city && <input type="hidden" name="city" value={city} />}
        {condition && <input type="hidden" name="condition" value={condition} />}
        {purpose && <input type="hidden" name="purpose" value={purpose} />}
        {sort !== "newest" && <input type="hidden" name="sort" value={sort} />}
        {min && <input type="hidden" name="min" value={min} />}
        {max && <input type="hidden" name="max" value={max} />}
        <button className="rounded-full bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700">
          Search
        </button>
      </form>

      <FilterChips category={category} categories={categories} />

      {/* Advanced filters */}
      <form
        method="GET"
        action="/listings"
        className="mt-3 flex flex-wrap items-end gap-3 rounded-xl border border-zinc-200 bg-white p-3"
      >
        {q && <input type="hidden" name="q" value={q} />}
        {category && <input type="hidden" name="category" value={category} />}
        {location && <input type="hidden" name="location" value={location} />}

        <label className="text-xs font-medium text-zinc-600">
          State
          <select
            name="state"
            defaultValue={state ?? ""}
            className="mt-1 block w-40 rounded-lg border border-zinc-300 px-3 py-1.5 text-sm bg-white outline-none focus:border-emerald-600"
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
          <input
            type="text"
            name="city"
            defaultValue={city ?? ""}
            placeholder="e.g. Ikeja"
            className="mt-1 block w-32 rounded-lg border border-zinc-300 px-3 py-1.5 text-sm outline-none focus:border-emerald-600"
          />
        </label>

        <label className="text-xs font-medium text-zinc-600">
          Condition
          <select
            name="condition"
            defaultValue={condition ?? ""}
            className="mt-1 block w-32 rounded-lg border border-zinc-300 px-3 py-1.5 text-sm bg-white outline-none focus:border-emerald-600"
          >
            <option value="">Any</option>
            <option value="new">New</option>
            <option value="used">Used</option>
          </select>
        </label>

        {isRealEstate && (
          <label className="text-xs font-medium text-zinc-600">
            Purpose
            <select
              name="purpose"
              defaultValue={purpose ?? ""}
              className="mt-1 block w-36 rounded-lg border border-zinc-300 px-3 py-1.5 text-sm bg-white outline-none focus:border-emerald-600"
            >
              <option value="">Any</option>
              <option value="sale">For Sale</option>
              <option value="rent">For Rent</option>
            </select>
          </label>
        )}

        <label className="text-xs font-medium text-zinc-600">
          Min price (₦)
          <input
            type="number"
            name="min"
            min={0}
            defaultValue={min ?? ""}
            placeholder="0"
            className="mt-1 block w-28 rounded-lg border border-zinc-300 px-3 py-1.5 text-sm outline-none focus:border-emerald-600"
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
            className="mt-1 block w-28 rounded-lg border border-zinc-300 px-3 py-1.5 text-sm outline-none focus:border-emerald-600"
          />
        </label>

        <label className="text-xs font-medium text-zinc-600">
          Sort by
          <select
            name="sort"
            defaultValue={sort}
            className="mt-1 block w-44 rounded-lg border border-zinc-300 px-3 py-1.5 text-sm bg-white outline-none focus:border-emerald-600"
          >
            {SORT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>

        <button className="rounded-full bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700">
          Apply
        </button>
        <Link
          href="/listings"
          className="rounded-full border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-600 hover:border-emerald-600"
        >
          Reset
        </Link>
      </form>
    </>
  );
}

function PageFallback() {
  return (
    <div className="flex flex-col gap-4">
      <div className="h-8 w-48 animate-pulse rounded bg-zinc-200" />
      <div className="h-10 w-full animate-pulse rounded-full bg-zinc-200" />
      <div className="h-24 w-full animate-pulse rounded-xl bg-zinc-100" />
      <ResultsFallback />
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
    q: first(params.q),
    location: first(params.location),
    state: first(params.state),
    city: first(params.city),
    condition: first(params.condition),
    purpose: first(params.purpose),
    sort: first(params.sort),
    min: first(params.min),
    max: first(params.max),
    page: Math.max(1, Number(first(params.page)) || 1),
  };

  const { categories, states } = await loadPublicCatalog();

  return (
    <>
      <SearchPanel query={query} categories={categories} states={states} />
      <Suspense fallback={<ResultsFallback />}>
        <Results query={query} categories={categories} />
      </Suspense>
    </>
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
