import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { supabase } from "@/lib/supabase";
import { loadPublicCatalog } from "@/lib/catalog";
import ListingCard from "@/components/ListingCard";

async function LatestAds() {
  await connection(); // fresh listings on every request

  const { data: listings } = await supabase
    .from("listings")
    .select("*")
    .eq("status", "active")
    .order("created_at", { ascending: false })
    .limit(8);

  if (!listings || listings.length === 0) {
    return (
      <div className="mt-4 rounded-lg border border-dashed border-zinc-300 bg-white p-10 text-center">
        <p className="text-4xl">🏷️</p>
        <p className="mt-3 font-medium">No ads yet — be the first!</p>
        <Link
          href="/post"
          className="mt-2 inline-block text-sm font-medium text-emerald-700"
        >
          Post a free ad →
        </Link>
      </div>
    );
  }

  return (
    <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
      {listings.map((listing) => (
        <ListingCard key={listing.id} listing={listing} />
      ))}
    </div>
  );
}

function AdsFallback() {
  return (
    <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
      {Array.from({ length: 4 }).map((_, i) => (
        <div
          key={i}
          className="h-44 animate-pulse rounded-lg border border-zinc-200 bg-white"
        />
      ))}
    </div>
  );
}

// Categories come from the database (managed in /admin/catalog), with a
// fallback to the original hardcoded list if migration 0012 hasn't run.
async function CategoryGrid() {
  const { categories } = await loadPublicCatalog();

  return (
    <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
      {categories.map((cat) => (
        <li key={cat.id}>
          <Link
            href={`/listings?category=${encodeURIComponent(cat.name)}`}
            className="block rounded-lg border border-zinc-200 bg-white px-4 py-5 text-center text-sm font-medium shadow-sm hover:border-emerald-600 hover:text-emerald-700"
          >
            {cat.name}
          </Link>
        </li>
      ))}
    </ul>
  );
}

function CategoryGridFallback() {
  return (
    <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
      {Array.from({ length: 4 }).map((_, i) => (
        <div
          key={i}
          className="h-16 animate-pulse rounded-lg border border-zinc-200 bg-white"
        />
      ))}
    </div>
  );
}

export default function Home() {
  return (
    <div className="flex flex-col flex-1 bg-zinc-50 text-zinc-900">
      {/* Hero */}
      <section className="bg-white border-b border-zinc-200">
        <div className="mx-auto max-w-6xl px-4 py-14 text-center">
          <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
            Buy &amp; sell near you. <span className="text-emerald-600">Free.</span>
          </h1>
          <p className="mt-4 text-lg text-zinc-600">
            Post an ad in minutes, no fees. Chat directly with buyers and sellers.
          </p>
          <form
            action="/listings"
            className="mt-8 mx-auto flex max-w-xl items-center gap-2 rounded-full border border-zinc-300 bg-white p-2 shadow-sm"
          >
            <input
              type="search"
              name="q"
              placeholder="Search for anything…"
              className="min-w-0 flex-1 bg-transparent px-4 py-2 text-sm outline-none"
            />
            <button className="rounded-full bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700">
              Search
            </button>
          </form>
        </div>
      </section>

      {/* Categories */}
      <section className="mx-auto w-full max-w-6xl px-4 py-10">
        <div className="flex items-baseline justify-between">
          <h2 className="text-lg font-semibold">Browse categories</h2>
          <Link href="/listings" className="text-sm font-medium text-emerald-700">
            See all →
          </Link>
        </div>
        <Suspense fallback={<CategoryGridFallback />}>
          <CategoryGrid />
        </Suspense>
      </section>

      {/* Latest ads */}
      <section className="mx-auto w-full max-w-6xl px-4 pb-14">
        <div className="flex items-baseline justify-between">
          <h2 className="text-lg font-semibold">Latest ads</h2>
          <Link href="/listings" className="text-sm font-medium text-emerald-700">
            Browse all →
          </Link>
        </div>
        <Suspense fallback={<AdsFallback />}>
          <LatestAds />
        </Suspense>
      </section>
    </div>
  );
}
