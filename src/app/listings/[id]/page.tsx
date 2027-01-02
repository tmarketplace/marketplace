import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { supabase } from "@/lib/supabase";
import { conditionLabel, computeModelPriceStats, computePriceStats, formatPrice, isFeatured, isTop, listingImages, memberTenure, normalizeCondition, priceLabel, propertySpecs, timeAgo } from "@/lib/listings";
import { attachSellers } from "@/lib/sellers";
import { fetchCategoryAttributes, fetchListingValues, type SpecRow } from "@/lib/attributes";
import ChatButton from "@/components/ChatButton";
import ReportButton from "@/components/ReportButton";
import ImageGallery from "@/components/ImageGallery";
import FeatureButton from "@/components/FeatureButton";
import OwnerAdActions from "@/components/OwnerAdActions";
import PaymentReturn from "@/components/PaymentReturn";
import ViewTracker from "@/components/ViewTracker";
import SaveButton from "@/components/SaveButton";
import ShareButtons from "@/components/ShareButtons";
import ResponseBadge from "@/components/ResponseBadge";
import RatingBadge from "@/components/RatingBadge";
import ShowContact from "@/components/ShowContact";
import ListingCard from "@/components/ListingCard";

async function getListing(id: string) {
  // No status filter here: RLS decides who may see what (the public only
  // ever gets 'active' rows; owners and admins also see their own/queued ads).
  const { data } = await supabase
    .from("listings")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  return data;
}

/** Other live ads in the same category — the "keep browsing" grid (0023). */
async function getSimilar(listing: { id: string; category: string }) {
  const { data } = await supabase
    .from("listings")
    .select("*")
    .eq("category", listing.category)
    .eq("status", "active")
    .neq("id", listing.id)
    .order("listings_featured_rank", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(4);
  // Card trust line — see src/lib/sellers.ts.
  return await attachSellers(data ?? []);
}

export async function generateMetadata(
  props: PageProps<"/listings/[id]">,
): Promise<Metadata> {
  const { id } = await props.params;
  const listing = await getListing(id);
  if (!listing) return { title: "Ad not found" };

  const price = priceLabel(listing);
  const place = listing.location ? ` in ${listing.location}` : "";
  const conditionText = listing.condition
    ? `${conditionLabel(listing.condition)} — `
    : "";
  const specText = propertySpecs(listing).length
    ? `${propertySpecs(listing).join(" · ")} — `
    : "";
  const description = `${specText}${conditionText}${price}${place} — ${listing.title}. ${
    listing.description || "View details and chat with the seller."
  }`.slice(0, 160);
  const image = listingImages(listing).find((src) => src.startsWith("http")) ?? null;
  // Branded fallback — must be set explicitly: a page-level openGraph object
  // without `images` would otherwise lose the file-based opengraph-image.
  const fallbackImage = { url: "/opengraph-image", width: 1200, height: 630 };

  return {
    title: `${listing.title} — ${price}${place}`,
    description,
    alternates: { canonical: `/listings/${id}` },
    openGraph: {
      title: listing.title,
      description,
      type: "article",
      images: image ? [{ url: image }] : [fallbackImage],
    },
    twitter: {
      card: "summary_large_image",
      title: listing.title,
      description,
      images: image ? [image] : ["/opengraph-image"],
    },
  };
}

async function ListingContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const { data: listing, error } = await supabase
    .from("listings")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (error || !listing) notFound();

  // Seller identity for the lightweight seller profile card — profiles are
  // publicly readable, and `verified` is set only by staff (0011_user_admin.sql).
  // RUN-21 adds `phone` and RUN-24 adds `is_official_store`: if a column
  // isn't there yet, retry one step leaner — the seller card must never
  // break over a missing field.
  let { data: seller, error: sellerErr } = await supabase
    .from("profiles")
    .select("full_name, verified, created_at, phone, is_official_store, blue_verified")
    .eq("id", listing.user_id)
    .maybeSingle();
  if (sellerErr && /blue_verified/i.test(sellerErr.message)) {
    // RUN-27 not run yet — drop the blue-mark column, keep the rest
    ({ data: seller, error: sellerErr } = await supabase
      .from("profiles")
      .select("full_name, verified, created_at, phone, is_official_store")
      .eq("id", listing.user_id)
      .maybeSingle());
  }
  if (sellerErr && /phone|is_official_store/i.test(sellerErr.message)) {
    ({ data: seller, error: sellerErr } = await supabase
      .from("profiles")
      .select("full_name, verified, created_at, phone")
      .eq("id", listing.user_id)
      .maybeSingle());
  }
  if (sellerErr && /phone/i.test(sellerErr.message)) {
    ({ data: seller, error: sellerErr } = await supabase
      .from("profiles")
      .select("full_name, verified, created_at")
      .eq("id", listing.user_id)
      .maybeSingle());
  }

  const { count: activeListings } = await supabase
    .from("listings")
    .select("id", { count: "exact", head: true })
    .eq("user_id", listing.user_id)
    .eq("status", "active");

  // C3: public Pro check (0015) — entitlement rows stay behind RLS.
  const { data: isPro } = await supabase.rpc("is_pro_seller", {
    p_user_id: listing.user_id,
  });

  // 0023 — same-category live ads for the bottom grid (never this one)
  const similar = await getSimilar(listing);

  // 0026 — campus & landmark tags ("Near UNILAG Main Gate"); a missing
  // table (pre-RUN-19) or a missing embed just means no chips.
  const { data: tagRows } = await supabase
    .from("listing_landmarks")
    .select("landmark_id, landmarks(name)")
    .eq("listing_id", listing.id);
  const nearbyNames = (tagRows ?? [])
    .map((r) => {
      const raw = r.landmarks as
        | { name?: string }
        | { name?: string }[]
        | null;
      const name = Array.isArray(raw) ? raw[0]?.name : raw?.name;
      return name ?? null;
    })
    .filter((n): n is string => !!n);

  // Wave 2 — the specs system (RUN-22). Both reads are null-safe:
  // pre-RUN the tables don't exist and the section simply doesn't
  // render (and JSON-LD stays clean).
  const attrDefs = await fetchCategoryAttributes(listing.category);
  const attrValues = await fetchListingValues(listing.id);
  const specRows: SpecRow[] =
    attrDefs && attrValues
      ? attrDefs
          .map((a) => ({ label: a.name, value: attrValues[a.id] ?? "" }))
          .filter((r) => r.value !== "")
      : [];

  const images = listingImages(listing);
  const featured = isFeatured(listing);
  const top = isTop(listing);
  const isSwap = listing.deal_type === "swap";
  // Legacy pre-RUN-19 rows still say "new"/"used" — normalize once so the
  // badge colour and JSON-LD itemCondition agree with the relabel RUN-19 does.
  const cond = normalizeCondition(listing.condition);
  const conditionBadge = conditionLabel(cond);
  const specs = propertySpecs(listing);

  const sellerName = seller?.full_name || "Tonlists member";
  const initials =
    sellerName
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w: string) => w[0]?.toUpperCase() ?? "")
      .join("") || "T";
  // Wave 2 — tenure in Jiji's phrasing ("Joined Dec 2026", "3 yrs on
  // Tonlists" once accounts age); null without a seller date.
  const tenure = memberTenure(seller?.created_at);
  const locationParts =
    listing.location
      ?.split(",")
      .map((s: string) => s.trim())
      .filter(Boolean) ?? [];
  const stateLabel =
    locationParts.length > 1 ? locationParts[locationParts.length - 1] : null;

  // Market price for this MODEL (Tony, 29 Dec): same category, sale ads,
  // NATIONWIDE (no state filter) — then only titles that resolve to the
  // same model count (src/lib/listings.ts sameModel), and the line stays
  // hidden below 3 matches. Swap ads ask for an item, not money.
  let market: ReturnType<typeof computePriceStats> = null;
  if (!isSwap) {
    const { data: marketRows } = await supabase
      .from("listings")
      .select("title, price")
      .eq("status", "active")
      .eq("category", listing.category)
      .eq("deal_type", "sale")
      .or("purpose.is.null,purpose.eq.sale")
      .neq("id", listing.id)
      .not("price", "is", null);
    market = computeModelPriceStats(
      listing.title,
      (marketRows ?? []).map((r) => ({ title: r.title, price: Number(r.price) })),
    );
  }

  // Free (₦0) leads on its own — "Free /year" would read as a price.
  const freeAd = !isSwap && listing.price === 0;
  const priceBlock = isSwap ? (
    <>
      Swap
      {listing.price != null && listing.price > 0 && (
        <span className="text-base font-medium text-zinc-500">
          {" "}
          +{formatPrice(listing.price)} wanted
        </span>
      )}
    </>
  ) : (
    <>
      {formatPrice(listing.price)}
      {listing.purpose === "rent" && !freeAd && (
        <span className="text-base font-medium text-zinc-500"> /year</span>
      )}
    </>
  );

  return (
    <>
      <PaymentReturn message="✅ Payment received — your ad is now featured." />
      {/* 0021 — one view beacon per visit (never the owner's own) */}
      <ViewTracker targetId={listing.id} ownerId={listing.user_id} kind="view" />
      {listing.status !== "active" && (
        <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          {listing.status === "pending" &&
            "⏳ This ad is waiting for review — it's hidden from search and listings until approved."}
          {listing.status === "removed" &&
            "This ad was rejected and isn't visible to the public. Edit it to resubmit for review."}
          {listing.status === "sold" && "This ad is marked as sold."}
        </div>
      )}

      {/* Jiji-style breadcrumb: Home › Category › title */}
      <nav
        aria-label="Breadcrumb"
        className="mb-4 flex items-center gap-1.5 overflow-hidden text-xs text-zinc-500"
      >
        <Link href="/" className="shrink-0 font-medium hover:text-emerald-700">
          Home
        </Link>
        <span aria-hidden className="text-zinc-300">
          ›
        </span>
        <Link
          href={`/listings?category=${encodeURIComponent(listing.category)}`}
          className="shrink-0 font-medium hover:text-emerald-700"
        >
          {listing.category}
        </Link>
        {/* RUN-25 — subcategory crumb (null for pre-subcategory ads) */}
        {listing.subcategory && (
          <>
            <span aria-hidden className="text-zinc-300">
              ›
            </span>
            <Link
              href={`/listings?category=${encodeURIComponent(listing.category)}&sub=${encodeURIComponent(listing.subcategory)}`}
              className="shrink-0 font-medium hover:text-emerald-700"
            >
              {listing.subcategory}
            </Link>
          </>
        )}
        {/* RUN-31 — level-3 crumb (null for pre-RUN-31 ads) */}
        {listing.sub_subcategory && (
          <>
            <span aria-hidden className="text-zinc-300">
              ›
            </span>
            <Link
              href={`/listings?category=${encodeURIComponent(listing.category)}&sub=${encodeURIComponent(listing.subcategory)}&sub2=${encodeURIComponent(listing.sub_subcategory)}`}
              className="shrink-0 font-medium hover:text-emerald-700"
            >
              {listing.sub_subcategory}
            </Link>
          </>
        )}
        <span aria-hidden className="text-zinc-300">
          ›
        </span>
        <span className="truncate text-zinc-700">{listing.title}</span>
      </nav>

      <div className="grid gap-8 md:grid-cols-2">
        {/* Layout (Tony, 30 Dec): the DOM order IS the phone order —
            picture → details (title, price, spec pills) → description —
            so the buy actions sit right under the picture and the spec
            pills always land above the Description, no order utilities
            in the way. Desktop places explicitly: picture top-left,
            details spanning both rows on the right, description under
            the picture. The old Specifications table was the duplicate
            display Tony flagged ("specs appear twice") — gone; the pills
            under the price are the single specs block and still feed the
            JSON-LD below. */}
        <div className="md:col-start-1 md:row-start-1">
          <ImageGallery images={images} alt={listing.title} />
        </div>

        <div className="md:col-start-2 md:row-start-1 md:row-span-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-block rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
              {listing.category}
            </span>
            {/* Boost badges, restyled (Wave 1): Featured = gold/diamond,
                Top = distinct black — matching the cards. */}
            {featured && (
              <span className="inline-block rounded-full bg-gradient-to-r from-amber-300 via-amber-400 to-amber-500 px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-amber-950 ring-1 ring-amber-600/40">
                ◆ Featured
              </span>
            )}
            {top && (
              <span className="inline-block rounded-full bg-zinc-900 px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-white ring-1 ring-zinc-600/50">
                ▲ Top
              </span>
            )}
            {conditionBadge && (
              <span
                className={`inline-block rounded-full border px-3 py-1 text-xs font-semibold ${
                  cond === "brand_new"
                    ? "border-emerald-300 bg-emerald-100 text-emerald-800"
                    : cond === "foreign_used"
                      ? "border-sky-300 bg-sky-100 text-sky-800"
                      : "border-zinc-300 bg-zinc-100 text-zinc-700"
                }`}
              >
                {conditionBadge}
              </span>
            )}
            {stateLabel && (
              <span className="inline-block rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs font-medium text-zinc-600">
                📍 {stateLabel}
              </span>
            )}
            {/* 0026 — campus & landmark proximity tags */}
            {nearbyNames.map((name) => (
              <span
                key={name}
                className="inline-block rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-medium text-sky-700"
              >
                📍 Near {name}
              </span>
            ))}
          </div>

          {specs.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {specs.map((s) => (
                <span
                  key={s}
                  className="rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-medium text-sky-800"
                >
                  {s}
                </span>
              ))}
            </div>
          )}

          <h1 className="mt-4 text-2xl font-extrabold tracking-tight sm:text-3xl">
            {listing.title}
          </h1>
          {/* RUN-24 — the price with its Negotiable/Fixed pill beside it
              (preselected Negotiable on the post form; hidden for swaps
              and for free ads — nothing to negotiate about) */}
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <p className="text-3xl font-extrabold tracking-tight text-emerald-700 sm:text-4xl">
              {priceBlock}
            </p>
            {!isSwap &&
              !freeAd &&
              (listing.price_type === "negotiable" ||
                listing.price_type === "fixed") && (
                <span
                  className={`inline-block rounded-full border px-3 py-1 text-xs font-semibold ${
                    listing.price_type === "fixed"
                      ? "border-zinc-300 bg-zinc-100 text-zinc-700"
                      : "border-amber-200 bg-amber-50 text-amber-700"
                  }`}
                >
                  {listing.price_type === "fixed"
                    ? "🔒 Fixed price"
                    : "💬 Negotiable"}
                </span>
              )}
          </div>
          {/* RUN-23 — quick spec pills right under the price. Brand is
              a link (Tony, 30 Dec): tapping "Apple" browses every Apple
              listing — iPhone, iPad, Mac — through the search. */}
          {specRows.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {specRows.map((r) => (
                <span
                  key={r.label}
                  className="rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-xs font-medium text-zinc-700"
                >
                  {r.label}:{" "}
                  {r.label === "Brand" ? (
                    <Link
                      href={`/listings?q=${encodeURIComponent(r.value)}`}
                      className="font-semibold text-emerald-700 hover:underline"
                    >
                      {r.value}
                    </Link>
                  ) : (
                    <span className="font-semibold text-zinc-900">
                      {r.value}
                    </span>
                  )}
                </span>
              ))}
            </div>
          )}
          {/* Market price for this MODEL (same-model ads, nationwide,
              ≥3 matches — see computeModelPriceStats). */}
          {market && (
            <p className="mt-1.5 text-xs text-zinc-500 sm:text-sm">
              💰 Market price for this model:{" "}
              <span className="font-semibold text-zinc-700">
                {formatPrice(market.min)} – {formatPrice(market.max)}
              </span>{" "}
              · median{" "}
              <span className="font-semibold text-zinc-700">
                {formatPrice(market.median)}
              </span>{" "}
              across {market.count} ad{market.count === 1 ? "" : "s"}
            </p>
          )}
          <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-zinc-500">
            {listing.location && (
              <span className="inline-flex items-center gap-1">
                <span aria-hidden>📍</span> {listing.location}
              </span>
            )}
            {listing.location && <span aria-hidden>·</span>}
            <span>Listed {timeAgo(listing.created_at)}</span>
            {/* Public view count (Wave 1) — views_count is a plain
                listings column, readable by everyone since 0021. */}
            {typeof listing.views_count === "number" &&
              listing.views_count > 0 && (
                <>
                  <span aria-hidden>·</span>
                  <span>
                    {listing.views_count} view
                    {listing.views_count === 1 ? "" : "s"}
                  </span>
                </>
              )}
          </p>

          {/* Seller card → the full profile page (avatar, name, member since, active ads) */}
          <Link
            href={`/seller/${listing.user_id}`}
            className="card mt-5 flex items-center gap-3 p-3.5 transition hover:border-emerald-500"
          >
            <div
              aria-hidden
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-sm font-bold text-emerald-800"
            >
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-zinc-900">
                <span className="truncate">{sellerName}</span>
                {/* RUN-27 — blue mark (Facebook-style), names only */}
                {seller?.blue_verified && (
                  <span
                    title="Verified by Tonlists"
                    aria-label="Verified by Tonlists"
                    className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#1877f2] text-[10px] font-bold leading-none text-white"
                  >
                    ✓
                  </span>
                )}
                {seller?.verified && (
                  <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                    ✓ Verified
                  </span>
                )}
                {/* RUN-24 — official store badge (owner's account only) */}
                {seller?.is_official_store && (
                  <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[11px] font-medium text-white">
                    ✅ Tonlists Direct
                  </span>
                )}
                {isPro && (
                  <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700">
                    ⭐ Pro seller
                  </span>
                )}
              </p>
              <p className="mt-0.5 text-xs text-zinc-500">
                {tenure ?? "Tonlists seller"}
                {typeof activeListings === "number" && activeListings > 0
                  ? ` · ${activeListings} active ad${activeListings === 1 ? "" : "s"}`
                  : ""}
              </p>
              {/* 0025 — ★ average, now linking to the reviews on the
                  profile ("N reviews →", Wave 2); hidden until RUN-18
                  + 1 review. */}
              <RatingBadge
                sellerId={listing.user_id}
                href={`/seller/${listing.user_id}#reviews`}
              />
              {/* 0023 — reply-speed badge; hidden until RUN-16 + 3 replies */}
              <ResponseBadge sellerId={listing.user_id} />
            </div>
            <span
              aria-hidden
              className="shrink-0 text-xs font-medium text-emerald-700"
            >
              View profile →
            </span>
          </Link>

          {/* RUN-24 — the fulfillment promise, only on official-store
              listings (Tony's own ads, flagged in RUN-24) */}
          {seller?.is_official_store && (
            <p className="mt-2 rounded-xl border border-emerald-100 bg-emerald-50/70 px-3 py-2 text-xs leading-relaxed text-emerald-900">
              <span className="font-semibold">
                Verified &amp; Fulfilled by Tonlists
              </span>{" "}
              — physically inspected and tested for quality before dispatch.
            </p>
          )}

          {/* Wave 2 — "Show contact": only for sellers who gave a
              phone (RUN-21); no phone means chat-only as before. */}
          {seller?.phone && (
            <ShowContact phone={seller.phone} listingId={listing.id} />
          )}

          {/* Owner-only boost (C1) — renders nothing for everyone else.
              Wave 2 adds the owner's "Mark unavailable" toggle below it. */}
          <div className="mt-4 space-y-2">
            <FeatureButton
              listingId={listing.id}
              ownerId={listing.user_id}
              featuredUntil={listing.featured_until}
            />
            <OwnerAdActions
              listingId={listing.id}
              ownerId={listing.user_id}
              status={listing.status}
            />
          </div>

          {/* 0024 — chat opens the quick-message popup; desktop gets the
              same two actions as the sticky bar (0026). A free ad gets
              only Chat: there is nothing to offer on a Free item — the
              same reason its Negotiable/Fixed pill is hidden above. */}
          <div className="hidden gap-2 md:flex">
            <ChatButton listing={listing} grow />
            {!freeAd && (
              <ChatButton
                listing={listing}
                grow
                dark
                shopperOnly
                label="🤝 Make an offer"
                preset="I'd like to make an offer: ₦"
              />
            )}
          </div>

          {/* Safety tips */}
          <div className="mt-5 rounded-2xl border border-emerald-100 bg-emerald-50/60 p-4">
            <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-emerald-900">
              <span aria-hidden>🛡️</span> Safety tips
            </p>
            <ul className="mt-2 space-y-1 text-xs leading-relaxed text-emerald-900/90">
              <li>• Meet in a public place during the day.</li>
              <li>• Inspect the item and test it before you pay.</li>
              <li>• Never send money in advance or pay before meeting.</li>
            </ul>
          </div>

          {/* RUN-4 — flag the ad, parked right under the safety tips
              (Tony, 29 Dec: where buyers look when something's off) */}
          <ReportButton listingId={listing.id} sellerId={listing.user_id} />

          {/* 0023 — save for later + share */}
          <div className="mt-4 space-y-3">
            <SaveButton listingId={listing.id} />
            <ShareButtons
              title={listing.title}
              path={`/listings/${listing.id}`}
            />
          </div>
        </div>

        {/* Description sits under the picture on desktop and last in the
            phone flow — directly below the spec pills, the one specs
            display (eBay-style: item → price/specs → seller → about). */}
        <div className="md:col-start-1 md:row-start-2">
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
            <h2 className="text-lg font-bold tracking-tight">Description</h2>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-zinc-700">
              {listing.description || "No description provided."}
            </p>
          </div>
        </div>
      </div>

      {/* Structured data: lets Google show price & item info in results */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "Product",
            name: listing.title,
            description: listing.description || undefined,
            image: images.filter((src) => src.startsWith("http")),
            itemCondition:
              cond === "brand_new"
                ? "https://schema.org/NewCondition"
                : cond
                  ? "https://schema.org/UsedCondition"
                  : undefined,
            // Wave 2 — the spec pills as search-result rich data
            // (RUN-22); omitted entirely when the ad has no values.
            additionalProperty:
              specRows.length > 0
                ? specRows.map((r) => ({
                    "@type": "PropertyValue",
                    name: r.label,
                    value: r.value,
                  }))
                : undefined,
            // Swap ads ask for an item, not money — no offer to quote (0026).
            offers: isSwap
              ? undefined
              : {
                  "@type": "Offer",
                  price: listing.price ?? 0,
                  priceCurrency: "NGN",
                  availability:
                    listing.status === "active"
                      ? "https://schema.org/InStock"
                      : "https://schema.org/SoldOut",
                  url: `https://tonlists.netlify.app/listings/${listing.id}`,
                },
          }),
        }}
      />

      {/* Description lives inside the grid above (under the picture on
          desktop, after the details on mobile); the spec pills in the
          details are the single Specifications display. */}

      {/* 0023 — keep browsers browsing: live ads in the same category.
          Wave 2 hangs "Post Ad Like This" off the same header, shown
          whether or not any similar ads exist. */}
      <section className="mt-8" aria-label="Similar ads">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {similar.length > 0 && (
            <h2 className="text-lg font-bold tracking-tight">Similar ads</h2>
          )}
          <Link
            href={`/post?category=${encodeURIComponent(listing.category)}`}
            className="text-xs font-semibold text-emerald-700 hover:underline"
          >
            📋 Post an ad like this →
          </Link>
        </div>
        {similar.length > 0 && (
          <div className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-4">
            {similar.map((s) => (
              <ListingCard key={s.id} listing={s} />
            ))}
          </div>
        )}
      </section>

      {/* Sticky mobile contact bar — two high-contrast actions (0026):
          price/title above, Chat + Make an offer always visible. Free
          ads show Chat alone (no offer to make) so the bar never puts
          "🤝 Make an offer" next to a price of Free. */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-zinc-200 bg-white/95 px-4 py-3 shadow-[0_-6px_20px_rgba(24,24,27,0.08)] backdrop-blur md:hidden">
        <div className="mx-auto max-w-4xl">
          <div className="flex items-baseline justify-between gap-3">
            <p className="min-w-0 truncate text-base font-extrabold text-emerald-700 sm:text-lg">
              {priceBlock}
            </p>
            <p className="min-w-0 truncate text-xs text-zinc-500">
              {listing.title}
            </p>
          </div>
          <div className="mt-2 flex gap-2">
            <ChatButton listing={listing} compact grow />
            {!freeAd && (
              <ChatButton
                listing={listing}
                compact
                grow
                dark
                shopperOnly
                label="🤝 Make an offer"
                preset="I'd like to make an offer: ₦"
              />
            )}
          </div>
        </div>
      </div>
    </>
  );
}

function DetailFallback() {
  return (
    <div className="grid gap-8 md:grid-cols-2">
      <div className="aspect-[4/3] animate-pulse rounded-2xl bg-zinc-200" />
      <div className="flex flex-col gap-3">
        <div className="h-6 w-24 animate-pulse rounded-full bg-zinc-200" />
        <div className="h-8 w-3/4 animate-pulse rounded bg-zinc-200" />
        <div className="h-10 w-32 animate-pulse rounded bg-zinc-200" />
        <div className="h-16 w-full animate-pulse rounded-2xl bg-zinc-200" />
        <div className="h-12 w-full animate-pulse rounded-full bg-zinc-200" />
      </div>
    </div>
  );
}

export default async function ListingDetailPage(
  props: PageProps<"/listings/[id]">,
) {
  return (
    <div className="pb-safe-bar mx-auto w-full max-w-4xl px-4 py-6 md:py-8">
      <Link
        href="/listings"
        className="inline-flex items-center gap-1 text-sm font-medium text-zinc-600 hover:text-emerald-700"
      >
        ← Back to listings
      </Link>

      <div className="mt-4">
        <Suspense fallback={<DetailFallback />}>
          <ListingContent params={props.params} />
        </Suspense>
      </div>
    </div>
  );
}
