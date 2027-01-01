import Link from "next/link";
import type { Listing } from "@/lib/listings";
import SaveHeart from "@/components/SaveHeart";
import { isFeatured, isTop, listingCoverImage, memberTenure, normalizeCondition, priceLabel, purposeLabel, propertySpecs, timeAgo } from "@/lib/listings";

export default function ListingCard({ listing }: { listing: Listing }) {
  const imageUrl = listingCoverImage(listing);
  const specs = propertySpecs(listing);
  const featured = isFeatured(listing);
  const top = isTop(listing);

  // Jiji-style meta (Tony, 29 Dec): the condition (goods) or For
  // Sale/For Rent (property) sits BESIDE the location on the meta
  // line instead of floating over the photo. normalizeCondition maps
  // legacy pre-RUN-19 "new"/"used" rows too.
  const cond = normalizeCondition(listing.condition);
  const condText =
    cond === "brand_new"
      ? "Brand New"
      : cond === "foreign_used"
        ? "Foreign Used"
        : cond === "locally_used"
          ? "Locally Used"
          : purposeLabel(listing.purpose);

  const meta = [...specs, listing.location ?? null, condText]
    .filter(Boolean)
    .join(" · ");

  // Trust line (Jiji's "Verified ID · 5+ years on Jiji"): only when
  // the feed attached the seller — see src/lib/sellers.ts.
  const trust = [
    listing.seller?.verified ? "✓ Verified" : null,
    memberTenure(listing.seller?.created_at),
  ].filter(Boolean);

  return (
    // Browse batch — wrapper carries the group/translate so the heart
    // lifts with the card; SaveHeart sits beside the Link (no nesting).
    <div className="group relative h-full transition-all hover:-translate-y-0.5">
      <Link
        href={`/listings/${listing.id}`}
        className="flex h-full flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm transition-all hover:border-emerald-500 hover:shadow-md"
      >
      <div className="aspect-[4/3] bg-zinc-100 flex items-center justify-center overflow-hidden">
        {imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={imageUrl}
            alt={listing.title}
            className="h-full w-full object-cover group-hover:scale-105 transition-transform"
            loading="lazy"
          />
        ) : (
          <span className="text-3xl">🏷️</span>
        )}
      </div>

      {/* Boost badges, restyled (Wave 1): Featured = gold/diamond,
          Top = distinct black — never the same colour twice. */}
      {featured && (
        <span className="absolute right-2 top-2 rounded-md bg-gradient-to-br from-amber-300 via-amber-400 to-amber-500 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-950 shadow-sm ring-1 ring-amber-600/40">
          ◆ Featured
        </span>
      )}

      {top && (
        <span
          className={`absolute right-2 ${
            featured ? "top-8" : "top-2"
          } rounded-md bg-zinc-900 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-white shadow-sm ring-1 ring-zinc-600/50`}
        >
          ▲ Top
        </span>
      )}

      {/* RUN-24 — official store (Tonlists Direct): solid emerald chip,
          top-left, never colliding with the boost badges on the right. */}
      {listing.seller?.is_official_store && (
        <span className="absolute left-2 top-2 rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-white shadow-sm ring-1 ring-emerald-700/40">
          ✅ Tonlists Direct
        </span>
      )}

      <div className="flex flex-1 flex-col p-3">
        <span className="text-base font-semibold text-emerald-700">
          {priceLabel(listing)}
          {listing.purpose === "rent" && listing.price !== 0 && (
            <span className="text-xs font-medium text-zinc-500"> /yr</span>
          )}
        </span>
        <span className="mt-1 line-clamp-2 text-sm font-medium text-zinc-900">
          {listing.title}
        </span>
        {/* Two-line description snippet — the card sells the ad, not
            just the title (Jiji parity). */}
        {listing.description && (
          <span className="mt-1 line-clamp-2 text-xs leading-snug text-zinc-500">
            {listing.description}
          </span>
        )}
        {trust.length > 0 && (
          <span className="mt-1.5 text-[11px] font-medium text-zinc-400">
            {trust.join(" · ")}
          </span>
        )}
        <span className="mt-auto pt-2 text-xs text-zinc-500">
          {meta ? `${meta} · ` : ""}
          {timeAgo(listing.created_at)}
        </span>
      </div>
      </Link>
      <SaveHeart listingId={listing.id} />
    </div>
  );
}
