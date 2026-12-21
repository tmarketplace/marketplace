import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { formatPrice, listingImageUrl, timeAgo } from "@/lib/listings";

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
    .eq("status", "active")
    .maybeSingle();

  if (error || !listing) notFound();

  const imageUrl = listingImageUrl(listing.image_path);

  return (
    <>
      <div className="grid gap-6 md:grid-cols-2">
        <div className="aspect-[4/3] overflow-hidden rounded-xl border border-zinc-200 bg-zinc-100 flex items-center justify-center">
          {imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={imageUrl}
              alt={listing.title}
              className="h-full w-full object-cover"
            />
          ) : (
            <span className="text-6xl">🏷️</span>
          )}
        </div>

        <div>
          <span className="inline-block rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-medium text-emerald-700">
            {listing.category}
          </span>
          <h1 className="mt-3 text-2xl font-bold">{listing.title}</h1>
          <p className="mt-2 text-3xl font-bold text-emerald-700">
            {formatPrice(listing.price)}
          </p>
          <p className="mt-2 text-sm text-zinc-500">
            {listing.location ? `${listing.location} · ` : ""}
            Listed {timeAgo(listing.created_at)}
          </p>

          <button
            disabled
            title="Chat arrives in Phase 4"
            className="mt-5 w-full cursor-not-allowed rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white opacity-70"
          >
            💬 Chat with seller (coming soon)
          </button>

          <p className="mt-4 rounded-lg bg-zinc-50 border border-zinc-200 p-3 text-xs text-zinc-500">
            Stay safe: meet in a public place, inspect items before paying, and
            never send money in advance.
          </p>
        </div>
      </div>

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
