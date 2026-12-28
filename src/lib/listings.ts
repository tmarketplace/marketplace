export type Listing = {
  id: string;
  user_id: string;
  title: string;
  description: string;
  price: number;
  category: string;
  location: string | null;
  image_path: string | null;
  image_paths?: string[] | null;
  condition?: "new" | "used" | null;
  property_type?: string | null;
  purpose?: "sale" | "rent" | null;
  bedrooms?: number | null;
  status: string;
  created_at: string;
  featured_until?: string | null;
  top_until?: string | null;
  /** 0021 — absent until RUN-14 has run ("not tracked yet"). */
  views_count?: number | null;
  clicks_count?: number | null;
};

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;

export function listingImageUrl(imagePath: string | null): string | null {
  if (!imagePath || !url) return null;
  // Seed/sample ads may carry a full URL or an inline SVG tile instead of a
  // storage path
  if (imagePath.startsWith("http") || imagePath.startsWith("data:")) {
    return imagePath;
  }
  return `${url}/storage/v1/object/public/listing-images/${imagePath}`;
}

/** All displayable images for an ad, in upload order (newest format first). */
export function listingImages(listing: {
  image_paths?: string[] | null;
  image_path?: string | null;
}): string[] {
  const paths =
    listing.image_paths && listing.image_paths.length > 0
      ? listing.image_paths
      : listing.image_path
        ? [listing.image_path]
        : [];
  return paths
    .map(listingImageUrl)
    .filter((p): p is string => p !== null);
}

/** The cover image (first photo) — what cards and chat thumbnails show. */
export function listingCoverImage(
  listing: { image_paths?: string[] | null; image_path?: string | null },
): string | null {
  return listingImages(listing)[0] ?? null;
}

export function purposeLabel(
  purpose: "sale" | "rent" | null | undefined,
): string | null {
  if (purpose === "sale") return "For Sale";
  if (purpose === "rent") return "For Rent";
  return null;
}

export function bedroomsLabel(
  bedrooms: number | null | undefined,
): string | null {
  if (bedrooms == null) return null;
  return bedrooms === 0 ? "Self-contain" : `${bedrooms} bedroom${bedrooms > 1 ? "s" : ""}`;
}

/** Real Estate spec chips, e.g. ["Duplex", "For Rent", "4 bedrooms"] */
export function propertySpecs(listing: {
  category?: string;
  property_type?: string | null;
  purpose?: "sale" | "rent" | null;
  bedrooms?: number | null;
}): string[] {
  if (listing.category !== "Real Estate") return [];
  return [
    listing.property_type || null,
    purposeLabel(listing.purpose),
    bedroomsLabel(listing.bedrooms),
  ].filter((s): s is string => Boolean(s));
}

/** True while a paid boost is live (C1) — featured ads sit on top of the lists. */
export function isFeatured(listing: {
  featured_until?: string | null;
}): boolean {
  return (
    !!listing.featured_until && new Date(listing.featured_until) > new Date()
  );
}

/** True while a Top Ad boost is live (0018) — ranks above normal ads,
 *  below Featured. */
export function isTop(listing: {
  top_until?: string | null;
}): boolean {
  return !!listing.top_until && new Date(listing.top_until) > new Date();
}

export function formatPrice(price: number): string {
  // TODO(later): detect visitor country and pick currency automatically
  // (e.g.₦ for Nigeria, £ for UK). For now: Naira.
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 0,
  }).format(price);
}

export function timeAgo(iso: string): string {
  const seconds = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString("en-GB");
}
