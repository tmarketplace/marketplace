"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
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

const MAX_PHOTOS = 8;
const MIN_PHOTOS = 2;
const MAX_PHOTO_MB = 5;

type PhotoItem = {
  file: File;
  hash: string; // "" = could not hash → duplicate check skipped
  preview: string;
};

/** "Lagos State" / "Federal Capital Territory" → our dropdown values. */
function matchState(raw: unknown, states: string[]): string | undefined {
  if (typeof raw !== "string" || !raw.trim()) return undefined;
  const r = raw.toLowerCase().replace(/\s+state$/, "").trim();
  if (r.includes("federal capital") || r.includes("fct") || r === "abuja") {
    return states.includes("FCT (Abuja)") ? "FCT (Abuja)" : undefined;
  }
  return states.find((s) => {
    const t = s.toLowerCase().replace(/\s*\(.*\)$/, "");
    return t === r || r.includes(t) || t.includes(r);
  });
}

export default function PostPage() {
  const { user, loading } = useAuth();
  const router = useRouter();

  const [title, setTitle] = useState("");
  const [price, setPrice] = useState("");
  const [category, setCategory] = useState<string>(FALLBACK_CATEGORIES[0].name);
  const [state, setState] = useState<string>("");
  const [city, setCity] = useState("");
  const [condition, setCondition] = useState<"" | "new" | "used">("");
  const [propertyType, setPropertyType] = useState("");
  const [purpose, setPurpose] = useState<"" | "sale" | "rent">("");
  const [bedrooms, setBedrooms] = useState("");
  const [description, setDescription] = useState("");
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locMsg, setLocMsg] = useState<string | null>(null);

  // Catalog (categories + states) from the database, with the original
  // hardcoded lists as fallback until migration 0012 has run.
  const [categories, setCategories] = useState<CatalogCategory[]>(
    FALLBACK_CATEGORIES,
  );
  const [states, setStates] = useState<string[]>(FALLBACK_STATES);

  const stateTouched = useRef(false); // user picked a state manually
  const geoTried = useRef(false);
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
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [cats, regs] = await Promise.all([
        supabase.from("categories").select("*").order("sort_order").order("name"),
        supabase.from("regions").select("*").order("sort_order").order("name"),
      ]);
      if (cancelled) return;
      if (!cats.error && cats.data && cats.data.length > 0) {
        const list = cats.data.filter((c) => c.active);
        setCategories(list);
        setCategory((prev) =>
          list.some((c) => c.name === prev) ? prev : list[0].name,
        );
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

  // Detect the visitor's state from their device location (instead of a
  // hardcoded default). Falls back gracefully when permission is refused.
  useEffect(() => {
    if (!user || geoTried.current) return;
    if (typeof navigator === "undefined" || !navigator.geolocation) return;
    geoTried.current = true;
    setLocating(true);

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const { latitude, longitude } = pos.coords;
          const res = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&lat=${latitude}&lon=${longitude}`,
            { headers: { "Accept-Language": "en" } },
          );
          const json = await res.json();
          const addr = json.address ?? {};

          const detected = matchState(
            addr.state ?? addr.province ?? addr.region,
            statesRef.current,
          );
          if (detected && !stateTouched.current) setState(detected);

          const detectedCity = addr.city || addr.town || addr.village || "";
          if (detectedCity) setCity((c) => c || detectedCity);

          setLocMsg(
            detected
              ? `📍 Location found — ${detected}${detectedCity ? `, ${detectedCity}` : ""}`
              : "📍 Location found, but we couldn't match a state — pick it manually.",
          );
        } catch {
          setLocMsg("📍 Couldn't read your location — pick your state manually.");
        }
        setLocating(false);
      },
      () => {
        setLocating(false);
        setLocMsg("📍 Location access off — pick your state manually.");
      },
      { timeout: 9000, maximumAge: 600000 },
    );
  }, [user]);

  async function onPhotosChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;

    setError(null);
    setNotice(null);

    const room = MAX_PHOTOS - photos.length;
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
      // 1. Fingerprint the picture (skip check if we can't read it)
      let hash = "";
      try {
        hash = await imageHash(file);
        // 2. Has this picture ever been uploaded — by anyone?
        const { data: owner, error: rpcError } = await supabase.rpc(
          "photo_owner",
          { p_hash: hash },
        );
        if (!rpcError && owner) {
          if (owner !== user!.id) {
            blockedByOthers++;
          } else {
            blockedByMe++;
          }
          continue; // reject: picture already used before
        }
      } catch {
        hash = ""; // couldn't hash → no duplicate check for this file
      }

      added.push({ file, hash, preview: URL.createObjectURL(file) });
    }

    setPhotos((p) => [...p, ...added]);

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

  function removePhoto(index: number) {
    setPhotos((p) => {
      URL.revokeObjectURL(p[index].preview);
      return p.filter((_, i) => i !== index);
    });
    setError(null);
    setNotice(null);
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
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
    if (photos.length < MIN_PHOTOS) {
      setError(`Please upload at least ${MIN_PHOTOS} photos.`);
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
      // Watermark every photo, then upload — first one becomes the cover
      const paths: string[] = [];
      for (const photo of photos) {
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
        paths.push(path);
      }

      const location = `${city.trim()}, ${state}`;

      const legacy = {
        user_id: user.id,
        title: title.trim(),
        description: description.trim(),
        price: parsedPrice,
        category,
        location,
        image_path: paths[0] ?? null,
      };

      let { data: inserted, error: insertError } = await supabase
        .from("listings")
        .insert({
          ...legacy,
          image_paths: paths.length > 0 ? paths : null,
          condition: needsCondition ? condition : null,
          property_type: isRealEstate ? propertyType : null,
          purpose: isRealEstate && purpose ? purpose : null,
          bedrooms: needsBedrooms ? Number(bedrooms) : null,
        })
        .select("id")
        .single();

      // Graceful fallback: if the latest migration hasn't been run yet, the
      // newer columns don't exist — save with the legacy single-image shape.
      if (
        insertError &&
        /(image_paths|condition|property_type|purpose|bedrooms)/.test(
          insertError.message,
        )
      ) {
        ({ data: inserted, error: insertError } = await supabase
          .from("listings")
          .insert(legacy)
          .select("id")
          .single());
      }
      if (insertError) throw new Error(insertError.message);

      // Record photo fingerprints so duplicates can be blocked later.
      // (Silent failure is fine — protection activates once 0006 is run.)
      const fresh = photos.filter((p) => p.hash);
      if (fresh.length > 0) {
        await supabase.from("photos").insert(
          fresh.map((p) => ({
            owner_id: user.id,
            listing_id: inserted?.id ?? null,
            hash: p.hash,
          })),
        );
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

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-10">
      <h1 className="text-2xl font-bold">Post an ad — free</h1>
      <p className="mt-1 text-sm text-zinc-600">
        Fill in the details. Every ad is reviewed before it goes live.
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

        {/* Location: state (auto-detected) + city, no zip code */}
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium">
            State *
            <select
              required
              value={state}
              onChange={(e) => {
                stateTouched.current = true;
                setState(e.target.value);
              }}
              className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-emerald-600 bg-white"
            >
              <option value="">Choose state…</option>
              {states.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-xs font-normal text-zinc-500">
              {locating
                ? "📍 Detecting your location…"
                : locMsg ?? "📍 We try to detect your state automatically."}
            </span>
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
            First photo = cover. Every photo is watermarked with{" "}
            <strong>Tonlists</strong>, and any picture uploaded before — by you
            or anyone else — is rejected.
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

        {photos.length > 0 && (
          <ul className="flex flex-wrap gap-3">
            {photos.map((photo, i) => (
              <li key={i} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={photo.preview}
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
          {busy ? "Publishing…" : "Publish ad — free"}
        </button>
      </form>
    </div>
  );
}
