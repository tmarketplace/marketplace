import Link from "next/link";
import type { Listing } from "@/lib/listings";
import { isFeatured, isTop, listingCoverImage, normalizeCondition, priceLabel, purposeLabel, propertySpecs, timeAgo } from "@/lib/listings";

export default function ListingCard({ listing }: { listing: Listing }) {
  const imageUrl = listingCoverImage(listing);
  const specs = propertySpecs(listing);
  const featured = isFeatured(listing);
  const top = isTop(listing);

  // Badge priority: condition for goods, For Sale/For Rent for property.
  // 0026 — three conditions (Brand New / Foreign Used / Locally Used);
  // swap ads show their deal in the price slot instead of a naira figure.
  // normalizeCondition maps legacy pre-RUN-19 "new"/"used" rows too.
  const cond = normalizeCondition(listing.condition);
  const badgeText =
    cond === "brand_new"
      ? "Brand New"
      : cond === "foreign_used"
        ? "Foreign Used"
        : cond === "locally_used"
          ? "Locally Used"
          : purposeLabel(listing.purpose);
  const badgeClass =
    cond === "foreign_used"
      ? "bg-sky-600 text-white"
      : cond === "locally_used"
        ? "bg-zinc-900/80 text-white"
        : cond === "brand_new"
          ? "bg-emerald-600 text-white"
          : listing.purpose === "rent"
            ? "bg-amber-500 text-white"
            : "bg-emerald-600 text-white";

  const metaPrefix = [
    ...(specs.length > 0 ? [specs.join(" · ")] : []),
    ...(listing.location ? [listing.location] : []),
  ].join(" · ");

  return (
    <Link
      href={`/listings/${listing.id}`}
      className="group relative flex flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm transition-all hover:-translate-y-0.5 hover:border-emerald-500 hover:shadow-md"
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

      {badgeText && (
        <span
          className={`absolute left-2 top-2 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${badgeClass}`}
        >
          {badgeText}
        </span>
      )}

      {featured && (
        <span className="absolute right-2 top-2 rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
          ⭐ Featured
        </span>
      )}

      {top && (
        <span
          className={`absolute right-2 ${
            featured ? "top-8" : "top-2"
          } rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white`}
        >
          🔝 Top
        </span>
      )}

      <div className="flex flex-1 flex-col p-3">
        <span className="text-base font-semibold text-emerald-700">
          {priceLabel(listing)}
          {listing.purpose === "rent" && (
            <span className="text-xs font-medium text-zinc-500"> /yr</span>
          )}
        </span>
        <span className="mt-1 line-clamp-2 text-sm font-medium text-zinc-900">
          {listing.title}
        </span>
        <span className="mt-auto pt-2 text-xs text-zinc-500">
          {metaPrefix ? `${metaPrefix} · ` : ""}
          {timeAgo(listing.created_at)}
        </span>
      </div>
    </Link>
  );
}
