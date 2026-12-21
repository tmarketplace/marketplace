"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { CATEGORIES, NIGERIAN_STATES, NO_CONDITION_CATEGORIES, PROPERTY_TYPES, BEDROOM_OPTIONS } from "@/lib/constants";

const MAX_PHOTOS = 8;
const MAX_PHOTO_MB = 5;

export default function PostPage() {
  const { user, loading } = useAuth();
  const router = useRouter();

  const [title, setTitle] = useState("");
  const [price, setPrice] = useState("");
  const [category, setCategory] = useState<string>(CATEGORIES[0]);
  const [state, setState] = useState<string>(NIGERIAN_STATES[0]);
  const [city, setCity] = useState("");
  const [condition, setCondition] = useState<"" | "new" | "used">("");
  const [propertyType, setPropertyType] = useState("");
  const [purpose, setPurpose] = useState<"" | "sale" | "rent">("");
  const [bedrooms, setBedrooms] = useState("");
  const [description, setDescription] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const needsCondition = !(NO_CONDITION_CATEGORIES as readonly string[]).includes(
    category,
  );
  const isRealEstate = category === "Real Estate";
  // Land has no bedrooms; everything else property-ish does
  const needsBedrooms =
    isRealEstate && propertyType !== "" && propertyType !== "Land";

  // Redirect guests to the login page
  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);

  useEffect(() => {
    // Condition is meaningless for services/jobs/real-estate — clear it when hidden
    if (!needsCondition) setCondition("");
  }, [needsCondition]);

  useEffect(() => {
    // Leaving Real Estate clears its property fields
    if (!isRealEstate) {
      setPropertyType("");
      setPurpose("");
      setBedrooms("");
    }
  }, [isRealEstate]);

  function onPhotosChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    const room = MAX_PHOTOS - photos.length;
    const accepted = files.filter((f) => f.size <= MAX_PHOTO_MB * 1024 * 1024);
    const tooBig = files.length - accepted.length;

    if (tooBig > 0) {
      setError(`Some photos were skipped — max ${MAX_PHOTO_MB}MB each.`);
    } else {
      setError(null);
    }

    const next = accepted.slice(0, Math.max(0, room));
    if (accepted.length > next.length) {
      setError(`You can upload up to ${MAX_PHOTOS} photos.`);
    }

    setPhotos((p) => [...p, ...next]);
    setPreviews((p) => [...p, ...next.map((f) => URL.createObjectURL(f))]);
    e.target.value = ""; // allow picking the same files again
  }

  function removePhoto(index: number) {
    URL.revokeObjectURL(previews[index]);
    setPhotos((p) => p.filter((_, i) => i !== index));
    setPreviews((p) => p.filter((_, i) => i !== index));
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    setError(null);

    const parsedPrice = Number(price);
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      setError("Please enter a valid price.");
      return;
    }
    if (title.trim().length < 3) {
      setError("Title must be at least 3 characters.");
      return;
    }
    if (needsCondition && !condition) {
      setError("Please choose whether the item is new or used.");
      return;
    }
    if (isRealEstate && !propertyType) {
      setError("Please choose the property type (apartment, duplex, land…).");
      return;
    }
    if (isRealEstate && !purpose) {
      setError("Please choose For Sale or For Rent.");
      return;
    }
    if (needsBedrooms && !bedrooms) {
      setError("Please choose the number of bedrooms.");
      return;
    }

    setBusy(true);
    try {
      // Upload every photo, in order — first one becomes the cover
      const paths: string[] = [];
      for (const photo of photos) {
        const ext = (photo.name.split(".").pop() || "jpg").toLowerCase();
        const path = `${user.id}/${crypto.randomUUID()}.${ext}`;
        const { error: uploadError } = await supabase.storage
          .from("listing-images")
          .upload(path, photo, { upsert: false });
        if (uploadError) throw new Error(uploadError.message);
        paths.push(path);
      }

      const location =
        city.trim() && state ? `${city.trim()}, ${state}` : state || null;

      const legacy = {
        user_id: user.id,
        title: title.trim(),
        description: description.trim(),
        price: parsedPrice,
        category,
        location,
        image_path: paths[0] ?? null,
      };

      let { error: insertError } = await supabase.from("listings").insert({
        ...legacy,
        image_paths: paths.length > 0 ? paths : null,
        condition: needsCondition ? condition : null,
        property_type: isRealEstate ? propertyType : null,
        purpose: isRealEstate && purpose ? purpose : null,
        bedrooms: needsBedrooms ? Number(bedrooms) : null,
      });

      // Graceful fallback: if the latest migration hasn't been run yet, the
      // newer columns don't exist — save with the legacy single-image shape.
      if (
        insertError &&
        /(image_paths|condition|property_type|purpose|bedrooms)/.test(
          insertError.message,
        )
      ) {
        ({ error: insertError } = await supabase.from("listings").insert(legacy));
      }
      if (insertError) throw new Error(insertError.message);

      router.push("/my-ads");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      setBusy(false);
    }
  }

  if (loading || !user) {
    return (
      <div className="flex flex-1 items-center justify-center py-24 text-sm text-zinc-500">
        Loading…
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-10">
      <h1 className="text-2xl font-bold">Post an ad — free</h1>
      <p className="mt-1 text-sm text-zinc-600">
        Fill in the details. Your ad goes live immediately.
      </p>

      {error && (
        <div className="mt-4 rounded-lg bg-red-50 border border-red-200 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <form onSubmit={onSubmit} className="mt-6 flex flex-col gap-4">
        <label className="text-sm font-medium">
          Title *
          <input
            type="text"
            required
            maxLength={100}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. iPhone 13 — 128GB, excellent condition"
            className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
          />
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium">
            Price (₦) *
            <input
              type="number"
              required
              min={0}
              step="1"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="0 for free"
              className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </label>
          <label className="text-sm font-medium">
            Category *
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-emerald-600 bg-white"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
        </div>

        {needsCondition && (
          <label className="text-sm font-medium">
            Condition *
            <select
              value={condition}
              onChange={(e) => setCondition(e.target.value as "" | "new" | "used")}
              className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-emerald-600 bg-white"
            >
              <option value="">Choose…</option>
              <option value="new">New</option>
              <option value="used">Used</option>
            </select>
          </label>
        )}

        {/* Real Estate: property-specific fields (instead of New/Used) */}
        {isRealEstate && (
          <div className="grid gap-4 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 sm:grid-cols-3">
            <label className="text-sm font-medium">
              Property type *
              <select
                value={propertyType}
                onChange={(e) => setPropertyType(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm bg-white outline-none focus:border-emerald-600"
              >
                <option value="">Choose…</option>
                {PROPERTY_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>

            <label className="text-sm font-medium">
              Purpose *
              <select
                value={purpose}
                onChange={(e) => setPurpose(e.target.value as "" | "sale" | "rent")}
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm bg-white outline-none focus:border-emerald-600"
              >
                <option value="">Choose…</option>
                <option value="sale">For Sale</option>
                <option value="rent">For Rent / Lease</option>
              </select>
            </label>

            {propertyType !== "Land" && (
              <label className="text-sm font-medium">
                Bedrooms *
                <select
                  value={bedrooms}
                  onChange={(e) => setBedrooms(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm bg-white outline-none focus:border-emerald-600"
                >
                  <option value="">Choose…</option>
                  {BEDROOM_OPTIONS.map((b) => (
                    <option key={b.value} value={b.value}>
                      {b.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}

        {/* Craigslist-style location: state + city (no zip code) */}
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium">
            State *
            <select
              value={state}
              onChange={(e) => setState(e.target.value)}
              className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-emerald-600 bg-white"
            >
              {NIGERIAN_STATES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm font-medium">
            City / Town
            <input
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              maxLength={60}
              placeholder="e.g. Ikeja"
              className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </label>
        </div>

        <label className="text-sm font-medium">
          Description
          <textarea
            rows={5}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe your item: condition, reason for selling, anything a buyer should know…"
            className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
          />
        </label>

        <div>
          <p className="text-sm font-medium">
            Photos <span className="font-normal text-zinc-500">(up to {MAX_PHOTOS})</span>
          </p>
          <p className="mt-0.5 text-xs text-zinc-500">
            The first photo becomes your ad&apos;s cover image.
          </p>
          <input
            type="file"
            accept="image/*"
            multiple
            disabled={photos.length >= MAX_PHOTOS}
            onChange={onPhotosChange}
            className="mt-2 block w-full text-sm text-zinc-600 file:mr-3 file:rounded-full file:border-0 file:bg-zinc-100 file:px-4 file:py-2 file:text-sm file:font-medium file:text-zinc-800 hover:file:bg-zinc-200 disabled:opacity-50"
          />
        </div>

        {previews.length > 0 && (
          <ul className="flex flex-wrap gap-3">
            {previews.map((src, i) => (
              <li key={i} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={src}
                  alt={`Photo ${i + 1}`}
                  className="h-24 w-24 rounded-lg border border-zinc-200 object-cover"
                />
                <button
                  type="button"
                  onClick={() => removePhoto(i)}
                  aria-label={`Remove photo ${i + 1}`}
                  className="absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center rounded-full bg-zinc-800 text-xs text-white hover:bg-red-600"
                >
                  ✕
                </button>
                {i === 0 && (
                  <span className="absolute bottom-1 left-1 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                    Cover
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}

        <button
          type="submit"
          disabled={busy}
          className="rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
        >
          {busy
            ? photos.length > 0
              ? `Uploading ${photos.length} photo${photos.length > 1 ? "s" : ""}…`
              : "Publishing…"
            : "Publish ad — free"}
        </button>
      </form>
    </div>
  );
}
