import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { supabase } from "@/lib/supabase";
import { timeAgo } from "@/lib/listings";
import { attachSellers } from "@/lib/sellers";
import ListingCard from "@/components/ListingCard";
import GoProButton from "@/components/GoProButton";
import PaymentReturn from "@/components/PaymentReturn";
import FollowButton from "@/components/FollowButton";
import ViewTracker from "@/components/ViewTracker";
import ResponseBadge from "@/components/ResponseBadge";
import ReviewForm from "@/components/ReviewForm";

type Seller = {
  id: string;
  full_name: string | null;
  verified: boolean;
  created_at: string;
  /** 0022 — absent until RUN-15 has run ("not tracked yet"). */
  views_count?: number | null;
  /** RUN-24 — absent until it has run ("not an official store"). */
  is_official_store?: boolean | null;
  /** RUN-27 — absent until it has run (no blue mark). */
  blue_verified?: boolean | null;
};

async function getSeller(id: string): Promise<Seller | null> {
  // profiles are publicly readable (0001); `verified` is staff-set only
  // (0011), so a seller can never badge themselves.
  let { data, error } = await supabase
    .from("profiles")
    .select("id, full_name, verified, created_at, views_count, is_official_store, blue_verified")
    .eq("id", id)
    .maybeSingle();
  if (error && /blue_verified/i.test(error.message)) {
    // RUN-27 not run yet — drop the blue-mark column, keep the rest
    ({ data, error } = await supabase
      .from("profiles")
      .select("id, full_name, verified, created_at, views_count, is_official_store")
      .eq("id", id)
      .maybeSingle());
  }
  if (error && /is_official_store/i.test(error.message)) {
    // RUN-24 not run yet — drop the badge column, keep the rest
    ({ data, error } = await supabase
      .from("profiles")
      .select("id, full_name, verified, created_at, views_count")
      .eq("id", id)
      .maybeSingle());
  }
  if (error && /views_count/i.test(error.message)) {
    // 0022 not run yet — the profile page must still render
    ({ data, error } = await supabase
      .from("profiles")
      .select("id, full_name, verified, created_at")
      .eq("id", id)
      .maybeSingle());
  }
  return (data as Seller | null) ?? null;
}

async function getActiveAds(userId: string) {
  // RLS already restricts listings to active rows for the public, so this
  // never leaks a queued or rejected ad. Live boosts first — Featured
  // above Top Ad above normal (0016 + 0018) — with a fallback when a
  // migration hasn't run yet.
  const run = (ranks: number) => {
    let q = supabase
      .from("listings")
      .select("*")
      .eq("user_id", userId)
      .eq("status", "active");
    if (ranks >= 1) q = q.order("listings_featured_rank", { ascending: false });
    if (ranks >= 2) q = q.order("listings_top_rank", { ascending: false });
    return q.order("created_at", { ascending: false });
  };
  let { data, error } = await run(2);
  if (error && /listings_top_rank/i.test(error.message)) {
    ({ data, error } = await run(1)); // 0018 not run yet
  }
  if (error && /listings_featured_rank/i.test(error.message)) {
    ({ data, error } = await run(0)); // 0016 not run yet
  }
  // Card trust line — see src/lib/sellers.ts.
  return await attachSellers(data ?? []);
}

export async function generateMetadata(
  props: PageProps<"/seller/[id]">,
): Promise<Metadata> {
  const { id } = await props.params;
  const seller = await getSeller(id);
  if (!seller) return { title: "Seller not found" };

  const name = seller.full_name || "Tonlists member";
  const description = seller.verified
    ? `${name} is a verified Tonlists seller. Browse their active ads and chat with them directly.`
    : `Browse the active ads from ${name} on Tonlists and chat with them directly.`;

  return {
    title: `${name} — active listings`,
    description,
    alternates: { canonical: `/seller/${id}` },
    openGraph: {
      title: `${name} on Tonlists`,
      description,
      type: "profile",
      images: [{ url: "/opengraph-image", width: 1200, height: 630 }],
    },
    twitter: {
      card: "summary_large_image",
      title: `${name} on Tonlists`,
      description,
      images: ["/opengraph-image"],
    },
  };
}

/** Static shell so the route still prerenders while data streams in. */
function SellerFallback() {
  return (
    <div className="mx-auto w-full max-w-6xl animate-pulse px-4 py-8">
      <div className="card p-5">
        <div className="flex items-center gap-4">
          <div className="h-16 w-16 shrink-0 rounded-full bg-zinc-200" />
          <div className="flex-1 space-y-2.5">
            <div className="h-5 w-48 rounded bg-zinc-200" />
            <div className="h-4 w-32 rounded bg-zinc-200" />
          </div>
        </div>
      </div>
      <div className="mt-8 h-5 w-56 rounded bg-zinc-200" />
      <div className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="aspect-[4/3] rounded-2xl bg-zinc-100" />
        ))}
      </div>
    </div>
  );
}

async function SellerContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const seller = await getSeller(id);
  if (!seller) notFound();

  const ads = await getActiveAds(id);

  // C3: the public Pro badge — entitlement rows stay behind RLS, this RPC
  // just answers yes/no (0015).
  const { data: isPro } = await supabase.rpc("is_pro_seller", {
    p_user_id: id,
  });

  // 0025 — average + count (null until RUN-18) and the recent reviews.
  const { data: ratingRow } = await supabase.rpc("seller_rating", {
    p_user_id: id,
  });
  const rating = Array.isArray(ratingRow) ? ratingRow[0] : ratingRow;
  const avg = Number(rating?.avg_rating);
  const ratingCount = Number(rating?.review_count);
  const hasRating = !!rating && ratingCount >= 1 && Number.isFinite(avg);

  const { data: reviewRows } = await supabase
    .from("reviews")
    .select("id, reviewer_id, rating, body, created_at")
    .eq("seller_id", id)
    .order("created_at", { ascending: false })
    .limit(10);
  const reviews = (reviewRows ?? []) as {
    id: string;
    reviewer_id: string;
    rating: number;
    body: string;
    created_at: string;
  }[];

  // Reviewer names in one round trip (profiles are public — 0001).
  let reviewerRows: { id: string; full_name: string | null }[] | null = null;
  const reviewerIds = [...new Set(reviews.map((r) => r.reviewer_id))];
  if (reviewerIds.length > 0) {
    const namesRes = await supabase
      .from("profiles")
      .select("id, full_name")
      .in("id", reviewerIds);
    reviewerRows = namesRes.data;
  }
  const nameById = new Map(
    (reviewerRows ?? []).map((p) => [p.id, p.full_name]),
  );

  const sellerName = seller.full_name?.trim() || "Tonlists member";
  const initials =
    sellerName
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? "")
      .join("") || "T";

  const memberSince = new Date(seller.created_at).toLocaleDateString("en-GB", {
    month: "short",
    year: "numeric",
  });

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8">
      <PaymentReturn message="✅ Payment received — you're a Pro seller now." />
      {/* 0022 — one profile-view beacon per visit (never the owner's own) */}
      <ViewTracker targetId={seller.id} ownerId={seller.id} kind="profile" />
      <nav aria-label="Breadcrumb" className="mb-5 text-sm text-zinc-500">
        <Link href="/listings" className="hover:text-emerald-700">
          All ads
        </Link>
        <span aria-hidden className="mx-1.5">
          /
        </span>
        <span className="text-zinc-700">Seller profile</span>
      </nav>

      <header className="card flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
        <div
          aria-hidden
          className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-xl font-bold text-emerald-800"
        >
          {initials}
        </div>

        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2">
            <span className="truncate text-2xl font-bold tracking-tight text-zinc-900">
              {sellerName}
            </span>
            {/* RUN-27 — blue mark (Facebook-style), names only */}
            {seller.blue_verified && (
              <span
                title="Verified by Tonlists"
                aria-label="Verified by Tonlists"
                className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#1877f2] text-[10px] font-bold leading-none text-white"
              >
                ✓
              </span>
            )}
            {seller.verified && (
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                ✓ Verified
              </span>
            )}
            {/* RUN-24 — official store badge (owner's account only) */}
            {seller.is_official_store && (
              <span className="rounded-full bg-emerald-600 px-2.5 py-0.5 text-xs font-semibold text-white">
                ✅ Tonlists Direct
              </span>
            )}
            {isPro && (
              <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700">
                ⭐ Pro seller
              </span>
            )}
          </p>
          <p className="mt-1 text-sm text-zinc-600">
            Member since {memberSince}
            <span aria-hidden className="mx-1.5">
              ·
            </span>
            <span>
              {ads.length} active ad{ads.length === 1 ? "" : "s"}
            </span>
            {/* 0022 — hidden until RUN-15 adds the column */}
            {(seller.views_count ?? null) !== null && (
              <>
                <span aria-hidden className="mx-1.5">
                  ·
                </span>
                <span>
                  {seller.views_count} view{seller.views_count === 1 ? "" : "s"}
                </span>
              </>
            )}
            {/* 0025 — ★ average; hidden until RUN-18 + 1 review */}
            {hasRating && (
              <>
                <span aria-hidden className="mx-1.5">
                  ·
                </span>
                <span className="font-medium text-amber-600">
                  ★ {avg.toFixed(1)} ({ratingCount} review
                  {ratingCount === 1 ? "" : "s"})
                </span>
              </>
            )}
          </p>
          {/* 0023 — reply-speed badge; hidden until RUN-16 + 3 replies */}
          <ResponseBadge sellerId={id} />
          {seller.verified && (
            <p className="mt-1.5 text-xs text-emerald-700">
              Verified by the Tonlists team — their identity has been checked.
            </p>
          )}
          {/* RUN-24 — the fulfillment promise for official-store sellers */}
          {seller.is_official_store && (
            <p className="mt-1.5 text-xs text-emerald-700">
              <span className="font-semibold">
                Verified &amp; Fulfilled by Tonlists
              </span>{" "}
              — physically inspected and tested for quality before dispatch.
            </p>
          )}
        </div>

        <div className="flex flex-col gap-2 sm:items-end">
          <FollowButton sellerId={id} />
          <GoProButton sellerId={id} />
          <Link href="/post" className="btn btn-primary">
            Post your own ad
          </Link>
        </div>
      </header>

      <section className="mt-8" aria-label={`${sellerName}'s active ads`}>
        <h1 className="text-xl font-bold tracking-tight text-zinc-900">
          Active ads from {sellerName}
        </h1>

        {ads.length === 0 ? (
          <div className="mt-4 rounded-2xl border border-dashed border-zinc-300 bg-white p-10 text-center">
            <p className="text-3xl">📭</p>
            <p className="mt-3 text-base font-semibold text-zinc-900">
              No active ads right now
            </p>
            <p className="mt-1 text-sm text-zinc-600">
              This seller has nothing listed at the moment — check back later.
            </p>
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
            {ads.map((listing) => (
              <ListingCard key={listing.id} listing={listing} />
            ))}
          </div>
        )}
      </section>

      {/* 0025 — ratings & reviews (RUN-18): the average, the recent
          reviews, and the form — only a buyer who chatted can write
          one (ReviewForm checks, RLS enforces). The `id` is the
          landing spot for the ad page's "N reviews →" link (Wave 2). */}
      <section id="reviews" className="mt-8 scroll-mt-24" aria-label="Reviews">
        <h2 className="text-lg font-bold tracking-tight text-zinc-900">
          Reviews
          {hasRating && (
            <span className="ml-2 text-sm font-normal text-zinc-500">
              ({ratingCount})
            </span>
          )}
        </h2>

        {hasRating ? (
          <p className="mt-1 flex items-center gap-1.5 text-sm text-zinc-600">
            <span aria-hidden className="text-amber-500">
              ★
            </span>
            <span className="font-semibold text-zinc-900">
              {avg.toFixed(1)}
            </span>
            <span>
              out of 5 from {ratingCount} buyer{ratingCount === 1 ? "" : "s"}
            </span>
          </p>
        ) : (
          <p className="mt-1 text-sm text-zinc-500">
            No reviews yet — buyers who chatted with{" "}
            {sellerName.split(/\s+/)[0]} can leave one.
          </p>
        )}

        {reviews.length > 0 && (
          <ul className="mt-4 space-y-3">
            {reviews.map((r) => (
              <li key={r.id} className="card p-4">
                <p className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-zinc-900">
                    {nameById.get(r.reviewer_id) || "Tonlists buyer"}
                  </span>
                  <span className="text-xs text-zinc-500">
                    {timeAgo(r.created_at)}
                  </span>
                </p>
                <p
                  className="mt-1 text-sm text-amber-500"
                  aria-label={`${r.rating} out of 5 stars`}
                >
                  <span aria-hidden>
                    {"★".repeat(r.rating)}
                    <span className="text-zinc-300">
                      {"★".repeat(5 - r.rating)}
                    </span>
                  </span>
                </p>
                {r.body && (
                  <p className="mt-1.5 whitespace-pre-wrap text-sm text-zinc-700">
                    {r.body}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}

        <ReviewForm sellerId={id} />
      </section>

      {/* Structured data: lets Google attach a name and profile to the ads */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "Person",
            name: sellerName,
            url: `/seller/${seller.id}`,
            memberSince: new Date(seller.created_at).getFullYear(),
          }),
        }}
      />

      <p className="mt-8 text-xs text-zinc-500">
        Listed {timeAgo(seller.created_at)} · Tonlists profiles show only
        public information.
      </p>
    </div>
  );
}

export default function SellerPage(props: PageProps<"/seller/[id]">) {
  return (
    <Suspense fallback={<SellerFallback />}>
      <SellerContent params={props.params} />
    </Suspense>
  );
}
