import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { supabase } from "@/lib/supabase";
import { formatPrice, listingImages, propertySpecs, timeAgo } from "@/lib/listings";
import ChatButton from "@/components/ChatButton";
import ReportButton from "@/components/ReportButton";
import ImageGallery from "@/components/ImageGallery";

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

export async function generateMetadata(
  props: PageProps<"/listings/[id]">,
): Promise<Metadata> {
  const { id } = await props.params;
  const listing = await getListing(id);
  if (!listing) return { title: "Ad not found" };

  const price = formatPrice(listing.price);
  const place = listing.location ? ` in ${listing.location}` : "";
  const conditionLabel = listing.condition ? `${listing.condition === "new" ? "New" : "Used"} — ` : "";
  const specText = propertySpecs(listing).length
    ? `${propertySpecs(listing).join(" · ")} — `
    : "";
  const description = `${specText}${conditionLabel}${price}${place} — ${listing.title}. ${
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

  // Seller identity for the "Sold by" line — profiles are publicly
  // readable, and `verified` is set only by staff (0011_user_admin.sql).
  const { data: seller } = await supabase
    .from("profiles")
    .select("full_name, verified")
    .eq("id", listing.user_id)
    .maybeSingle();

  const images = listingImages(listing);
  const conditionBadge =
    listing.condition === "new" ? "New" : listing.condition === "used" ? "Used" : null;
  const specs = propertySpecs(listing);

  return (
    <>
      {listing.status !== "active" && (
        <div className="mb-6 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          {listing.status === "pending" &&
            "⏳ This ad is waiting for review — it's hidden from search and listings until approved."}
          {listing.status === "removed" &&
            "This ad was rejected and isn't visible to the public. Edit it to resubmit for review."}
          {listing.status === "sold" && "This ad is marked as sold."}
        </div>
      )}
      <div className="grid gap-6 md:grid-cols-2">
        <ImageGallery images={images} alt={listing.title} />

        <div>
          <span className="inline-block rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-medium text-emerald-700">
            {listing.category}
          </span>
          {conditionBadge && (
            <span
              className={`ml-2 inline-block rounded-full border px-3 py-1 text-xs font-semibold ${
                listing.condition === "new"
                  ? "border-emerald-300 bg-emerald-100 text-emerald-800"
                  : "border-zinc-300 bg-zinc-100 text-zinc-700"
              }`}
            >
              {conditionBadge}
            </span>
          )}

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

          <h1 className="mt-3 text-2xl font-bold">{listing.title}</h1>
          <p className="mt-2 text-3xl font-bold text-emerald-700">
            {formatPrice(listing.price)}
            {listing.purpose === "rent" && (
              <span className="text-base font-medium text-zinc-500"> /year</span>
            )}
          </p>
          <p className="mt-2 text-sm text-zinc-500">
            {listing.location ? `${listing.location} · ` : ""}
            Listed {timeAgo(listing.created_at)}
          </p>

          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-zinc-600">
            Sold by {seller?.full_name || "a Tonlists member"}
            {seller?.verified && (
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                ✓ Verified
              </span>
            )}
          </p>

          <ChatButton listing={listing} />

          <p className="mt-4 rounded-lg bg-zinc-50 border border-zinc-200 p-3 text-xs text-zinc-500">
            Stay safe: meet in a public place, inspect items before paying, and
            never send money in advance.
          </p>

          <ReportButton listingId={listing.id} sellerId={listing.user_id} />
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
              listing.condition === "new"
                ? "https://schema.org/NewCondition"
                : listing.condition === "used"
                  ? "https://schema.org/UsedCondition"
                  : undefined,
            offers: {
              "@type": "Offer",
              price: listing.price,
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

      <div className="mt-8">
        <h2 className="text-lg font-semibold">Description</h2>
        <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-zinc-700">
          {listing.description || "No description provided."}
        </p>
      </div>
    </>
  );
}

function DetailFallback() {
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <div className="aspect-[4/3] animate-pulse rounded-xl bg-zinc-200" />
      <div className="flex flex-col gap-3">
        <div className="h-6 w-24 animate-pulse rounded bg-zinc-200" />
        <div className="h-8 w-3/4 animate-pulse rounded bg-zinc-200" />
        <div className="h-10 w-32 animate-pulse rounded bg-zinc-200" />
        <div className="h-12 w-full animate-pulse rounded-full bg-zinc-200" />
      </div>
    </div>
  );
}

export default async function ListingDetailPage(
  props: PageProps<"/listings/[id]">,
) {
  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-8">
      <Link
        href="/listings"
        className="text-sm font-medium text-zinc-600 hover:text-zinc-900"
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
