"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { PROPERTY_TYPES, BEDROOM_OPTIONS } from "@/lib/constants";
import {
  FALLBACK_CATEGORIES,
  FALLBACK_STATES,
  categoryNeedsCondition,
  isPropertyCategory,
  type CatalogCategory,
} from "@/lib/catalog";
import { imageHash, watermarkImage } from "@/lib/images";
import { listingImageUrl, type Listing } from "@/lib/listings";

const MAX_PHOTOS = 8;
const MIN_PHOTOS = 2;
const MAX_PHOTO_MB = 5;

type PhotoItem = {
  file: File;
  hash: string; // "" = could not hash → duplicate check skipped
  preview: string;
};

/** "City, State" → the two form fields (state must match our dropdown). */
function parseLocation(
  loc: string | null,
  states: string[],
): { city: string; state: string } {
  if (!loc) return { city: "", state: "" };
  const i = loc.lastIndexOf(", ");
  if (i === -1) return { city: loc, state: "" };
  const state = loc.slice(i + 2);
  const matched = states.find((s) => s === state);
  return { city: loc.slice(0, i), state: matched ?? "" };
}

export default function EditAdPage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-1 items-center justify-center py-24 text-sm text-zinc-500">
          Loading ad…
        </div>
      }
    >
      <EditAdContent />
    </Suspense>
  );
}

function EditAdContent() {
  const params = useParams<{ id: string }>();
  const listingId = params.id;
  const { user, loading } = useAuth();
  const router = useRouter();

  const [existing, setExisting] = useState<Listing | null>(null);
  const [originalPaths, setOriginalPaths] = useState<string[]>([]);
  const [keptPaths, setKeptPaths] = useState<string[]>([]);
  const [newPhotos, setNewPhotos] = useState<PhotoItem[]>([]);

  const [title, setTitle] = useState("");
  const [price, setPrice] = useState("");
  const [category, setCategory] = useState<string>(FALLBACK_CATEGORIES[0].name);
  const [state, setState] = useState("");
  const [city, setCity] = useState("");
  const [condition, setCondition] = useState<"" | "new" | "used">("");
  const [propertyType, setPropertyType] = useState("");
  const [purpose, setPurpose] = useState<"" | "sale" | "rent">("");
  const [bedrooms, setBedrooms] = useState("");
  const [description, setDescription] = useState("");

  // Catalog (categories + states) from the database, with the original
  // hardcoded lists as fallback until migration 0012 has run.
  const [categories, setCategories] = useState<CatalogCategory[]>(
    FALLBACK_CATEGORIES,
  );
  const [states, setStates] = useState<string[]>(FALLBACK_STATES);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<"loading" | "ready" | "missing">(
    "loading",
  );

  const loadedFor = useRef<string | null>(null);
  const statesRef = useRef<string[]>(FALLBACK_STATES);

  const needsCondition = categoryNeedsCondition(categories, category);
  const isRealEstate = isPropertyCategory(categories, category);
  const needsBedrooms =
    isRealEstate && propertyType !== "" && propertyType !== "Land";

  // Redirect guests to the login page
  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);

  // Load categories + states from the database (RLS only exposes active
  // rows; errors fall back to the hardcoded lists so the form always works).
  // The ad's own category is never overwritten here — if it is no longer
  // offered, the select below shows it as an extra option instead.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [cats, regs] = await Promise.all([
        supabase.from("categories").select("*").order("sort_order").order("name"),
        supabase.from("regions").select("*").order("sort_order").order("name"),
      ]);
      if (cancelled) return;
      if (!cats.error && cats.data && cats.data.length > 0) {
        setCategories(cats.data.filter((c) => c.active));
      }
      if (!regs.error && regs.data && regs.data.length > 0) {
        const list = regs.data.filter((r) => r.active).map((r) => r.name);
        setStates(list);
        statesRef.current = list;
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!needsCondition) setCondition("");
  }, [needsCondition]);

  useEffect(() => {
    if (!isRealEstate) {
      setPropertyType("");
      setPurpose("");
      setBedrooms("");
    }
  }, [isRealEstate]);

  // Load the ad (RLS + explicit owner check — you can only edit your own)
  useEffect(() => {
    if (!user || loadedFor.current === listingId) return;
    let cancelled = false;

    supabase
      .from("listings")
      .select("*")
      .eq("id", listingId)
      .eq("user_id", user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled) return;
        if (!data) {
          setStatus("missing");
          return;
        }
        loadedFor.current = listingId;
        setExisting(data);
        setTitle(data.title);
        setPrice(String(data.price));
        setCategory(data.category);
        setDescription(data.description ?? "");
        const { city: c, state: s } = parseLocation(data.location, statesRef.current);
        setCity(c);
        setState(s);
        setCondition(
          (data.condition as "new" | "used" | null) ?? "",
        );
        setPropertyType(data.property_type ?? "");
        setPurpose((data.purpose as "sale" | "rent" | null) ?? "");
        setBedrooms(
          data.bedrooms !== null && data.bedrooms !== undefined
            ? String(data.bedrooms)
            : "",
        );

        // Existing photos: newest format first, legacy single-image fallback
        const paths =
          data.image_paths && data.image_paths.length > 0
            ? data.image_paths
            : data.image_path
              ? [data.image_path]
              : [];
        setOriginalPaths(paths);
        setKeptPaths(paths);
        setStatus("ready");
      });

    return () => {
      cancelled = true;
    };
  }, [user, listingId]);

  async function onPhotosChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;

    setError(null);
    setNotice(null);

    const total = keptPaths.length + newPhotos.length;
    const room = MAX_PHOTOS - total;
    const tooBig = files.filter((f) => f.size > MAX_PHOTO_MB * 1024 * 1024);
    const inBudget = files
      .filter((f) => f.size <= MAX_PHOTO_MB * 1024 * 1024)
      .slice(0, Math.max(0, room));

    if (tooBig.length > 0) {
      setError(`Some photos were skipped — max ${MAX_PHOTO_MB}MB each.`);
    }
    if (files.length - tooBig.length > inBudget.length) {
      setNotice(`You can upload up to ${MAX_PHOTOS} photos — extras were skipped.`);
    }

    const added: PhotoItem[] = [];
    let blockedByOthers = 0;
    let blockedByMe = 0;

    for (const file of inBudget) {
      let hash = "";
      try {
        hash = await imageHash(file);
        const { data: owner, error: rpcError } = await supabase.rpc(
          "photo_owner",
          { p_hash: hash },
        );
        if (!rpcError && owner) {
          if (owner !== user!.id) {
            blockedByOthers++;
            continue; // another user's picture — always blocked
          }
          // Own picture: allowed only if it already belongs to THIS ad
          // (e.g. removed by mistake and re-added in the same session).
          const { data: mine } = await supabase
            .from("photos")
            .select("listing_id")
            .eq("hash", hash)
            .eq("owner_id", user!.id);
          const belongsHere = (mine ?? []).some(
            (r) => r.listing_id === listingId,
          );
          if (!belongsHere) {
            blockedByMe++;
            continue;
          }
        }
      } catch {
        hash = ""; // couldn't hash → no duplicate check for this file
      }

      added.push({ file, hash, preview: URL.createObjectURL(file) });
    }

    setNewPhotos((p) => [...p, ...added]);

    if (blockedByOthers > 0) {
      setError(
        `${blockedByOthers} photo${blockedByOthers > 1 ? "s were" : " was"} rejected: another user has already uploaded that image. Please use a new picture.`,
      );
    } else if (blockedByMe > 0) {
      setError(
        `${blockedByMe} photo${blockedByMe > 1 ? "s were" : " was"} rejected: you already uploaded ${blockedByMe === 1 ? "this picture" : "these pictures"} before. Please use a new picture.`,
      );
    }
  }

  function removeKept(index: number) {
    setKeptPaths((p) => p.filter((_, i) => i !== index));
    setError(null);
    setNotice(null);
  }

  function removeNew(index: number) {
    setNewPhotos((p) => {
      URL.revokeObjectURL(p[index].preview);
      return p.filter((_, i) => i !== index);
    });
    setError(null);
    setNotice(null);
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !existing) return;
    setError(null);
    setNotice(null);

    const parsedPrice = Number(price);
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      setError("Please enter a valid price.");
      return;
    }
    if (title.trim().length < 3) {
      setError("Title must be at least 3 characters.");
      return;
    }
    if (!state) {
      setError("Please choose your state.");
      return;
    }
    if (!city.trim()) {
      setError("Please enter your city / town.");
      return;
    }
    if (!description.trim()) {
      setError("Please add a description.");
      return;
    }
    const totalPhotos = keptPaths.length + newPhotos.length;
    if (totalPhotos < MIN_PHOTOS) {
      setError(`Please keep at least ${MIN_PHOTOS} photos on your ad.`);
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
      // Watermark + upload the NEW photos (existing ones stay as they are)
      const uploaded: string[] = [];
      for (const photo of newPhotos) {
        let blob: Blob;
        try {
          blob = await watermarkImage(photo.file);
        } catch {
          throw new Error(
            `Couldn't process "${photo.file.name}" — please use JPG or PNG photos.`,
          );
        }
        const path = `${user.id}/${crypto.randomUUID()}.jpg`;
        const { error: uploadError } = await supabase.storage
          .from("listing-images")
          .upload(path, blob, { contentType: "image/jpeg", upsert: false });
        if (uploadError) throw new Error(uploadError.message);
        uploaded.push(path);
      }

      const finalPaths = [...keptPaths, ...uploaded];
      const location = `${city.trim()}, ${state}`;

      const { error: updateError } = await supabase
        .from("listings")
        .update({
          title: title.trim(),
          description: description.trim(),
          price: parsedPrice,
          category,
          location,
          image_path: finalPaths[0] ?? null, // legacy single-image column
          image_paths: finalPaths,
          condition: needsCondition ? condition : null,
          property_type: isRealEstate ? propertyType : null,
          purpose: isRealEstate && purpose ? purpose : null,
          bedrooms: needsBedrooms ? Number(bedrooms) : null,
        })
        .eq("id", listingId)
        .eq("user_id", user.id);
      if (updateError) throw new Error(updateError.message);

      // Record fingerprints for the new photos (skip hashes this ad already
      // has a row for — re-added photos keep their original row).
      const { data: existingHashRows } = await supabase
        .from("photos")
        .select("hash")
        .eq("listing_id", listingId);
      const have = new Set((existingHashRows ?? []).map((r) => r.hash));
      const fresh = newPhotos.filter((p) => p.hash && !have.has(p.hash));
      if (fresh.length > 0) {
        await supabase.from("photos").insert(
          fresh.map((p) => ({
            owner_id: user.id,
            listing_id: listingId,
            hash: p.hash,
          })),
        );
      }

      // Clean up storage objects for photos removed from the ad
      // (seed ads may carry full URLs — only real storage paths are deleted).
      const removed = originalPaths.filter(
        (p) =>
          !finalPaths.includes(p) &&
          !p.startsWith("http") &&
          !p.startsWith("data:"),
      );
      if (removed.length > 0) {
        await supabase.storage.from("listing-images").remove(removed);
      }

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

  if (status === "missing") {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-16 text-center">
        <p className="text-4xl">🔍</p>
        <h1 className="mt-3 text-xl font-bold">Ad not found</h1>
        <p className="mt-1 text-sm text-zinc-600">
          This ad doesn&apos;t exist or isn&apos;t yours.
        </p>
        <Link
          href="/my-ads"
          className="mt-4 inline-block rounded-full bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
        >
          Back to my ads
        </Link>
      </div>
    );
  }

  if (status === "loading") {
    return (
      <div className="flex flex-1 items-center justify-center py-24 text-sm text-zinc-500">
        Loading ad…
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-10">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Edit your ad</h1>
        <Link
          href={`/listings/${listingId}`}
          className="text-sm font-medium text-emerald-700 hover:underline"
        >
          View live ad →
        </Link>
      </div>
      <p className="mt-1 text-sm text-zinc-600">
        Update the details below. Your changes are reviewed before your ad
        shows publicly again.
      </p>

      {error && (
        <div className="mt-4 rounded-lg bg-red-50 border border-red-200 p-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="mt-4 rounded-lg bg-amber-50 border border-amber-200 p-3 text-sm text-amber-800">
          {notice}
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
              {/* The ad's own category stays selectable even if it was
                  deactivated or removed from the public list. */}
              {!categories.some((c) => c.name === category) && (
                <option value={category}>{category}</option>
              )}
              {categories.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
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

        {/* Location: state + city, no zip code */}
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium">
            State *
            <select
              required
              value={state}
              onChange={(e) => setState(e.target.value)}
              className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-emerald-600 bg-white"
            >
              <option value="">Choose state…</option>
              {states.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm font-medium">
            City / Town *
            <input
              type="text"
              required
              value={city}
              onChange={(e) => setCity(e.target.value)}
              maxLength={60}
              placeholder="e.g. Ikeja"
              className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </label>
        </div>

        <label className="text-sm font-medium">
          Description *
          <textarea
            rows={5}
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe your item: condition, reason for selling, anything a buyer should know…"
            className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
          />
        </label>

        <div>
          <p className="text-sm font-medium">
            Photos *{" "}
            <span className="font-normal text-zinc-500">
              (at least {MIN_PHOTOS}, up to {MAX_PHOTOS})
            </span>
          </p>
          <p className="mt-0.5 text-xs text-zinc-500">
            First photo = cover. New photos are watermarked with{" "}
            <strong>Tonlists</strong>, and any picture uploaded before — by you
            or anyone else — is rejected.
          </p>
          <input
            type="file"
            accept="image/*"
            multiple
            disabled={keptPaths.length + newPhotos.length >= MAX_PHOTOS}
            onChange={onPhotosChange}
            className="mt-2 block w-full text-sm text-zinc-600 file:mr-3 file:rounded-full file:border-0 file:bg-zinc-100 file:px-4 file:py-2 file:text-sm file:font-medium file:text-zinc-800 hover:file:bg-zinc-200 disabled:opacity-50"
          />
        </div>

        {(keptPaths.length > 0 || newPhotos.length > 0) && (
          <ul className="flex flex-wrap gap-3">
            {keptPaths.map((path, i) => (
              <li key={`kept-${path}-${i}`} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={listingImageUrl(path) ?? ""}
                  alt={`Photo ${i + 1}`}
                  className="h-24 w-24 rounded-lg border border-zinc-200 object-cover"
                />
                <button
                  type="button"
                  onClick={() => removeKept(i)}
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
            {newPhotos.map((photo, i) => (
              <li key={`new-${i}`} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={photo.preview}
                  alt={`New photo ${i + 1}`}
                  className="h-24 w-24 rounded-lg border border-zinc-200 object-cover"
                />
                <button
                  type="button"
                  onClick={() => removeNew(i)}
                  aria-label={`Remove new photo ${i + 1}`}
                  className="absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center rounded-full bg-zinc-800 text-xs text-white hover:bg-red-600"
                >
                  ✕
                </button>
                {keptPaths.length === 0 && i === 0 && (
                  <span className="absolute bottom-1 left-1 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                    Cover
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}

        <div className="flex gap-3">
          <button
            type="submit"
            disabled={busy}
            className="rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {busy ? "Saving…" : "Save changes"}
          </button>
          <Link
            href="/my-ads"
            className="rounded-full border border-zinc-300 px-5 py-3 text-sm font-semibold text-zinc-700 hover:border-zinc-500"
          >
            Cancel
          </Link>
        </div>
      </form>
    </div>
  );
}
