import { Fragment, Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { supabase } from "@/lib/supabase";
import { loadPublicCatalog } from "@/lib/catalog";
import { stateFromLocation } from "@/lib/locations";
import { attachSellers } from "@/lib/sellers";
import BannerSlot from "@/components/BannerSlot";
import ListingCard from "@/components/ListingCard";

// Friendly icons for the seeded categories; new/renamed categories get a
// neutral tag icon so the grid never breaks when admin edits the catalog.
const CATEGORY_ICONS: Record<string, string> = {
  "Mobile Phones": "📱",
  Electronics: "💻",
  "Music & Studio Gear": "🎧",
  "Cars & Vehicles": "🚗",
  Furniture: "🛋️",
  Fashion: "👗",
  Jobs: "💼",
  "Real Estate": "🏠",
  Services: "🛠️",
};

function categoryIcon(name: string): string {
  return CATEGORY_ICONS[name] ?? "🏷️";
}

async function LatestAds() {
  await connection(); // fresh listings on every request

  // Live boosts first — Featured above Top Ad above normal (0016 + 0018).
  // When a migration hasn't run yet the order fails and we drop one level
  // at a time instead of breaking the page.
  const fetchLatest = (ranks: number) => {
    let q = supabase
      .from("listings")
      .select("*")
      .eq("status", "active");
    if (ranks >= 1) q = q.order("listings_featured_rank", { ascending: false });
    if (ranks >= 2) q = q.order("listings_top_rank", { ascending: false });
    return q.order("created_at", { ascending: false }).limit(8);
  };
  let { data: listings, error } = await fetchLatest(2);
  if (error && /listings_top_rank/i.test(error.message)) {
    ({ data: listings, error } = await fetchLatest(1)); // 0018 not run yet
  }
  if (error && /listings_featured_rank/i.test(error.message)) {
    ({ data: listings, error } = await fetchLatest(0)); // 0016 not run yet
  }

  // Card trust line (✓ Verified · tenure) — see src/lib/sellers.ts.
  await attachSellers(listings ?? []);

  if (!listings || listings.length === 0) {
    return (
      <div className="mt-4 rounded-2xl border border-dashed border-zinc-300 bg-white p-10 text-center">
        <p className="text-4xl">🏷️</p>
        <p className="mt-3 font-medium">No ads yet — be the first!</p>
        <Link href="/post" className="btn btn-primary mt-4">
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

// States that actually have live ads, most first — each one deep-links to
// /listings?state=X so the hero line doubles as navigation. Ad locations are
// free text ("City, State"), so the state is matched against the catalog
// (exact name or ", State" suffix); malformed rows are simply skipped.
async function PopularLocations() {
  await connection(); // fresh counts on every request

  const [{ data: rows }, { states }] = await Promise.all([
    supabase.from("listings").select("location").eq("status", "active"),
    loadPublicCatalog(),
  ]);

  const counts = new Map<string, number>();
  for (const row of rows ?? []) {
    const state = stateFromLocation(row.location, states);
    if (state) counts.set(state, (counts.get(state) ?? 0) + 1);
  }

  const popular = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);

  if (popular.length === 0) {
    return <span>📍 Lagos · Abuja · Port Harcourt · everywhere</span>;
  }

  return (
    <span className="inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
      <span aria-hidden>📍</span>
      {popular.map(([state], i) => (
        <Fragment key={state}>
          {i > 0 && (
            <span aria-hidden className="text-zinc-400">
              ·
            </span>
          )}
          <Link
            href={`/listings?state=${encodeURIComponent(state)}`}
            className="font-medium text-emerald-700 underline-offset-2 hover:underline"
          >
            {state}
          </Link>
        </Fragment>
      ))}
      <span aria-hidden className="text-zinc-400">
        ·
      </span>
      <span>everywhere</span>
    </span>
  );
}

function PopularLocationsFallback() {
  return <span>📍 Lagos · Abuja · Port Harcourt · everywhere</span>;
}

function AdsFallback() {
  return (
    <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
      {Array.from({ length: 4 }).map((_, i) => (
        <div
          key={i}
          className="h-52 animate-pulse rounded-2xl border border-zinc-200 bg-white"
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
    <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
      {categories.map((cat) => (
        <Link
          key={cat.id}
          href={`/listings?category=${encodeURIComponent(cat.name)}`}
          className="group flex items-center gap-3 rounded-2xl border border-zinc-200 bg-white p-3.5 shadow-sm transition-all hover:-translate-y-0.5 hover:border-emerald-500 hover:shadow-md"
        >
          <span
            aria-hidden
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-lg transition-colors group-hover:bg-emerald-100"
          >
            {categoryIcon(cat.name)}
          </span>
          <span className="text-sm font-semibold text-zinc-800 group-hover:text-emerald-700">
            {cat.name}
          </span>
        </Link>
      ))}
    </div>
  );
}

function CategoryGridFallback() {
  return (
    <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
      {Array.from({ length: 4 }).map((_, i) => (
        <div
          key={i}
          className="h-[4.25rem] animate-pulse rounded-2xl border border-zinc-200 bg-white"
        />
      ))}
    </div>
  );
}

const STEPS = [
  {
    title: "Post your ad — free",
    text: "Add a title, price, photos and your location. Takes about two minutes.",
    icon: "📝",
  },
  {
    title: "We review it",
    text: "Every ad is checked before going live, so buyers can shop with confidence.",
    icon: "✅",
  },
  {
    title: "Chat & sell safely",
    text: "Message directly in-app, agree a price, and meet in a public place.",
    icon: "🤝",
  },
];

export default function Home() {
  return (
    <div className="flex flex-1 flex-col bg-zinc-50 text-zinc-900">
      {/* Hero */}
      <section className="hero-wash border-b border-zinc-200/70">
        <div className="mx-auto max-w-6xl px-4 py-14 text-center sm:py-20">
          <p className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200/80 bg-white/80 px-3.5 py-1.5 text-xs font-semibold text-emerald-800 shadow-sm backdrop-blur">
            🇳🇬 Nigeria&apos;s free classifieds — buy &amp; sell near you
          </p>
          <h1 className="mt-5 text-4xl font-extrabold tracking-tight text-zinc-900 sm:text-6xl">
            Buy &amp; sell near you.{" "}
            <span className="text-emerald-600">Free.</span>
          </h1>
          <p className="mx-auto mt-4 max-w-xl text-base text-zinc-600 sm:text-lg">
            Post an ad in minutes, no fees. Chat directly with buyers and
            sellers across all 36 states and the FCT.
          </p>

          <form
            action="/listings"
            className="mx-auto mt-8 flex max-w-xl items-center gap-2 rounded-full border border-zinc-200 bg-white p-2 shadow-lg shadow-emerald-900/5"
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
              placeholder="Search phones, cars, houses, jobs…"
              className="min-w-0 flex-1 bg-transparent px-1 py-2.5 text-sm outline-none placeholder:text-zinc-400 sm:text-base"
            />
            <button type="submit" className="btn btn-primary">
              Search
            </button>
          </form>

          <p className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-zinc-500">
            <Suspense fallback={<PopularLocationsFallback />}>
              <PopularLocations />
            </Suspense>
            <span className="hidden sm:inline">·</span>
            <span>💸 No listing fees, no commission</span>
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Link href="/post" className="btn btn-primary">
              + Post a free ad
            </Link>
            <Link href="/listings" className="btn btn-ghost">
              Browse ads
            </Link>
          </div>
        </div>
      </section>

      {/* Sponsor banner (0018) — nothing renders when no banner is live */}
      <div className="mx-auto w-full max-w-6xl px-4 pt-6">
        <BannerSlot placement="homepage" />
      </div>

      {/* Advertise with us (0018) — the self-serve entry point for
          businesses: every paid product lives on /pricing */}
      <section className="mx-auto w-full max-w-6xl px-4 pt-6">
        <div className="flex flex-col gap-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold tracking-tight text-zinc-900">
              Advertise on Tonlists
            </h2>
            <p className="mt-1 max-w-xl text-sm text-zinc-600">
              Put your business in front of thousands of buyers — homepage
              and category banner spots, plus Featured and Top Ads that
              push your listings to the top.
            </p>
          </div>
          <Link
            href="/pricing#advertising"
            className="btn btn-primary shrink-0 px-5 py-2.5 text-sm"
          >
            See advertising options →
          </Link>
        </div>
      </section>

      {/* Categories */}
      <section className="mx-auto w-full max-w-6xl px-4 pt-10">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-xl font-bold tracking-tight">
            Browse categories
          </h2>
          <Link
            href="/listings"
            className="text-sm font-semibold text-emerald-700 hover:underline"
          >
            See all →
          </Link>
        </div>
        <Suspense fallback={<CategoryGridFallback />}>
          <CategoryGrid />
        </Suspense>
      </section>

      {/* Latest ads */}
      <section className="mx-auto w-full max-w-6xl px-4 py-10">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-xl font-bold tracking-tight">Latest ads</h2>
          <Link
            href="/listings"
            className="text-sm font-semibold text-emerald-700 hover:underline"
          >
            Browse all →
          </Link>
        </div>
        <Suspense fallback={<AdsFallback />}>
          <LatestAds />
        </Suspense>
      </section>

      {/* How it works */}
      <section className="border-y border-zinc-200 bg-white">
        <div className="mx-auto w-full max-w-6xl px-4 py-12">
          <div className="text-center">
            <p className="text-xs font-semibold uppercase tracking-widest text-emerald-700">
              Simple &amp; safe
            </p>
            <h2 className="mt-1 text-2xl font-bold tracking-tight">
              How Tonlists works
            </h2>
          </div>
          <ol className="mt-8 grid gap-4 sm:grid-cols-3">
            {STEPS.map((step, i) => (
              <li
                key={step.title}
                className="rounded-2xl border border-zinc-200 bg-zinc-50/60 p-5"
              >
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-600 text-sm font-bold text-white">
                    {i + 1}
                  </span>
                  <span aria-hidden className="text-2xl">
                    {step.icon}
                  </span>
                </div>
                <h3 className="mt-4 text-base font-semibold">{step.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-zinc-600">
                  {step.text}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Trust / safety */}
      <section className="mx-auto w-full max-w-6xl px-4 py-12">
        <div className="overflow-hidden rounded-3xl bg-gradient-to-br from-emerald-700 via-emerald-600 to-teal-600 px-6 py-8 text-white shadow-lg sm:px-10 sm:py-10">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="max-w-lg">
              <h2 className="text-2xl font-bold tracking-tight">
                Buy &amp; sell with confidence
              </h2>
              <ul className="mt-4 space-y-2 text-sm text-emerald-50">
                <li className="flex gap-2">
                  <span aria-hidden>🛡️</span>
                  Every ad is reviewed before it goes live.
                </li>
                <li className="flex gap-2">
                  <span aria-hidden>📍</span>
                  Meet in a public place and inspect items before paying.
                </li>
                <li className="flex gap-2">
                  <span aria-hidden>💬</span>
                  Keep chats on Tonlists and never send money in advance.
                </li>
              </ul>
            </div>
            <div className="flex shrink-0 flex-col gap-2 sm:items-end">
              <Link
                href="/post"
                className="btn bg-white text-emerald-800 hover:bg-emerald-50"
              >
                Start selling — free
              </Link>
              <Link
                href="/listings"
                className="rounded-full px-4 py-2 text-center text-sm font-semibold text-emerald-50 underline-offset-2 hover:underline"
              >
                Find something to buy →
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
