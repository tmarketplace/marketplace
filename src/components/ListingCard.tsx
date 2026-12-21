import Link from "next/link";
import type { Listing } from "@/lib/listings";
import { formatPrice, listingImageUrl, timeAgo } from "@/lib/listings";

export default function ListingCard({ listing }: { listing: Listing }) {
  const imageUrl = listingImageUrl(listing.image_path);

  return (
    <Link
      href={`/listings/${listing.id}`}
      className="group flex flex-col overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-sm hover:border-emerald-600"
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
      <div className="flex flex-1 flex-col p-3">
        <span className="text-base font-semibold text-emerald-700">
          {formatPrice(listing.price)}
        </span>
        <span className="mt-1 line-clamp-2 text-sm font-medium text-zinc-900">
          {listing.title}
        </span>
        <span className="mt-auto pt-2 text-xs text-zinc-500">
          {listing.location ? `${listing.location} · ` : ""}
          {timeAgo(listing.created_at)}
        </span>
      </div>
    </Link>
  );
}
