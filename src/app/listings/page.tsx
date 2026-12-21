import { Suspense } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { CATEGORIES } from "@/lib/constants";
import ListingCard from "@/components/ListingCard";

type Filters = { category?: string; q?: string };

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function FilterChips({ category, q }: Filters) {
  const withQ = (c: string) =>
    `/listings?category=${encodeURIComponent(c)}${q ? `&q=${encodeURIComponent(q)}` : ""}`;

  return (
    <div className="mt-4 flex flex-wrap gap-2">
      <Link
        href={q ? `/listings?q=${encodeURIComponent(q)}` : "/listings"}
        className={`rounded-full px-3 py-1.5 text-xs font-medium ${
          !category
            ? "bg-emerald-600 text-white"
            : "bg-white border border-zinc-200 text-zinc-700 hover:border-emerald-600"
        }`}
      >
        All
      </Link>
      {CATEGORIES.map((c) => (
        <Link
          key={c}
          href={withQ(c)}
          className={`rounded-full px-3 py-1.5 text-xs font-medium ${
            category === c
              ? "bg-emerald-600 text-white"
              : "bg-white border border-zinc-200 text-zinc-700 hover:border-emerald-600"
          }`}
        >
          {c}
        </Link>
      ))}
    </div>
  );
}

async function Results({ category, q }: Filters) {
  let query = supabase
    .from("listings")
    .select("*")
    .eq("status", "active")
    .order("created_at", { ascending: false })
    .limit(60);

  if (category) query = query.eq("category", category);
  if (q) query = query.or(`title.ilike.%${q}%,description.ilike.%${q}%`);

  const { data: listings, error } = await query;

  if (error) {
    return (
      <div className="mt-6 rounded-lg bg-red-50 border border-red-200 p-3 text-sm text-red-700">
        Could not load listings: {error.message}
      </div>
    );
  }

  if (!listings || listings.length === 0) {
    return (
      <div className="mt-10 rounded-lg border border-dashed border-zinc-300 bg-white p-10 text-center">
        <p className="text-4xl">🛒</p>
        <p className="mt-3 font-medium">No ads found</p>
        <p className="mt-1 text-sm text-zinc-600">
          Be the first —{" "}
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
      <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {listings.map((listing) => (
          <ListingCard key={listing.id} listing={listing} />
        ))}
      </div>
      <p className="mt-4 text-center text-sm text-zinc-500">
        {listings.length} ad{listings.length === 1 ? "" : "s"} shown
      </p>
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

async function ListingsView({ searchParams }: {
  searchParams: Promise<{ category?: string | string[]; q?: string | string[] }>;
}) {
  const { category: rawCategory, q: rawQ } = await searchParams;
  const category = first(rawCategory);
  const q = first(rawQ);

  return (
    <>
      <h1 className="text-2xl font-bold">
        {category ? category : q ? `Search: “${q}”` : "All listings"}
      </h1>

      <form className="mt-4 flex flex-col gap-3 sm:flex-row" action="/listings">
        <input
          type="search"
          name="q"
          defaultValue={q ?? ""}
          placeholder="Search ads…"
          className="flex-1 rounded-full border border-zinc-300 px-4 py-2 text-sm outline-none focus:border-emerald-600"
        />
        {category && <input type="hidden" name="category" value={category} />}
        <button className="rounded-full bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700">
          Search
        </button>
      </form>

      <FilterChips category={category} q={q} />

      <Suspense fallback={<ResultsFallback />}>
        <Results category={category} q={q} />
      </Suspense>
    </>
  );
}

function PageFallback() {
  return (
    <div className="flex flex-col gap-4">
      <div className="h-8 w-48 animate-pulse rounded bg-zinc-200" />
      <div className="h-10 w-full animate-pulse rounded-full bg-zinc-200" />
      <ResultsFallback />
    </div>
  );
}

export default async function ListingsPage(props: PageProps<"/listings">) {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8">
      <Suspense fallback={<PageFallback />}>
        <ListingsView searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}
