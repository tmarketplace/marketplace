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
  status: string;
  created_at: string;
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
