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
  fetchSubcategories,
  isPropertyCategory,
  type CatalogCategory,
} from "@/lib/catalog";
import { imageHash, toWebp, watermarkImage } from "@/lib/images";
import {
  CONDITIONS,
  PRICE_TYPES,
  listingImageUrl,
  normalizeCondition,
  type ConditionValue,
  type Listing,
} from "@/lib/listings";
import {
  fetchCategoryAttributes,
  fetchListingValues,
  saveListingValues,
  specFieldView,
  applyAttributeValue,
  type CategoryAttribute,
} from "@/lib/attributes";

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
  // Cover choice (Tony, 29 Dec): index into newPhotos that should lead
  // the saved order (null = keptPaths[0], or newPhotos[0] when nothing
  // is kept). image_path = finalPaths[0].
  const [newCoverIdx, setNewCoverIdx] = useState<number | null>(null);

  const [title, setTitle] = useState("");
  const [price, setPrice] = useState("");
  const [category, setCategory] = useState<string>(FALLBACK_CATEGORIES[0].name);
  const [state, setState] = useState("");
  const [city, setCity] = useState("");
  const [condition, setCondition] = useState<"" | ConditionValue>("");
  // 0026 — Sell | Swap toggle (goods only; property is always a sale).
  const [dealType, setDealType] = useState<"sale" | "swap">("sale");
  // RUN-25 — subcategory (OPTIONAL on this form — legacy ads never had
  // one) + RUN-24 — price type, preselected Negotiable.
  const [subcategories, setSubcategories] = useState<string[]>([]);
  const [subcategory, setSubcategory] = useState("");
  // RUN-31 — level-3 children of the chosen subcategory (Kids → Boys…).
  const [subSubcategories, setSubSubcategories] = useState<string[]>([]);
  const [subsubcategory, setSubsubcategory] = useState("");
  const [priceType, setPriceType] = useState<"negotiable" | "fixed">(
    "negotiable",
  );
  const [propertyType, setPropertyType] = useState("");
  const [purpose, setPurpose] = useState<"" | "sale" | "rent">("");
  const [bedrooms, setBedrooms] = useState("");
  const [description, setDescription] = useState("");

  // Wave 2 — optional contact phone (RUN-21), profile-level: prefilled
  // from the profile, saved with the ad. Empty = chat-only.
  const [phone, setPhone] = useState("");
  const [profilePhone, setProfilePhone] = useState<string | null>(null);
  // Watermark badge (1 Jan): the seller's name under "Posted on Tonlists".
  const [profileName, setProfileName] = useState<string>("");
  // Wave 2 — the specs system (RUN-22): the category's fields, what
  // the ad already said (loaded once with the listing), and current
  // edits. null defs = no RUN-22 / no fields yet.
  const [attrDefs, setAttrDefs] = useState<CategoryAttribute[] | null>(null);
  const [attrValues, setAttrValues] = useState<Record<string, string>>({});
  const [originalValues, setOriginalValues] = useState<Record<string, string>>(
    {},
  );

  // Catalog (categories + states) from the database, with the original
  // hardcoded lists as fallback until migration 0012 has run.
  const [categories, setCategories] = useState<CatalogCategory[]>(
    FALLBACK_CATEGORIES,
  );
  const [states, setStates] = useState<string[]>(FALLBACK_STATES);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false); // re-entry guard while saving
  const [status, setStatus] = useState<"loading" | "ready" | "missing">(
    "loading",
  );

  const loadedFor = useRef<string | null>(null);
  const statesRef = useRef<string[]>(FALLBACK_STATES);

  const needsCondition = categoryNeedsCondition(categories, category);
  const isRealEstate = isPropertyCategory(categories, category);
  const needsBedrooms =
    isRealEstate && propertyType !== "" && propertyType !== "Land";
  // Property can never be swapped — derived, so a category change
  // mid-edit never fights a stored toggle value.
  const effectiveDeal: "sale" | "swap" = isRealEstate ? "sale" : dealType;
  // A sale ad priced at 0 is a giveaway — it renders "Free" everywhere,
  // so the form must not offer a Negotiable/Fixed choice for it either.
  const isFree = effectiveDeal === "sale" && price.trim() !== "" && Number(price) === 0;

  // Redirect guests to the login page
  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);

  // Browser back/forward can restore this page from the bfcache with
  // the save button frozen as "Saving…" — always come back usable
  // (same fix as the post page, 29 Dec).
  useEffect(() => {
    const onPageShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      busyRef.current = false;
      setBusy(false);
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  // Don't let a refresh or tab close silently eat photo uploads that
  // are mid-save (the browser asks first).
  useEffect(() => {
    if (!busy) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [busy]);

  // Wave 2 — prefill the contact phone from the profile (RUN-21).
  // Pre-RUN-21 the column doesn't exist and this silently no-ops.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    supabase
      .from("profiles")
      .select("phone, full_name")
      .eq("id", user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled || !data) return;
        if (typeof data.full_name === "string" && data.full_name.trim()) {
          setProfileName(data.full_name.trim());
        }
        if (typeof data.phone !== "string") return;
        setProfilePhone(data.phone);
        setPhone(data.phone);
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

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

  // Wave 2 — spec fields follow the category (RUN-22); typed edits
  // reset on a category switch (they belonged to the old category's
  // fields). The ad's saved values load separately (originalValues)
  // and are merged in at render/submit time, so order never matters.
  useEffect(() => {
    let cancelled = false;
    fetchCategoryAttributes(category).then((defs) => {
      if (cancelled) return;
      setAttrDefs(defs);
      setAttrValues({});
    });
    return () => {
      cancelled = true;
    };
  }, [category]);

  // RUN-25 — subcategories follow the category (no table pre-RUN-25 →
  // [] and no dropdown). A sub picked for the old category clears
  // itself; the ad's own subcategory survives because the prefill
  // checks it against this very list on resolve.
  useEffect(() => {
    let cancelled = false;
    fetchSubcategories(category).then((list) => {
      if (cancelled) return;
      setSubcategories(list);
      setSubcategory((cur) => (list.includes(cur) ? cur : ""));
    });
    return () => {
      cancelled = true;
    };
  }, [category]);

  // RUN-31 — the chosen subcategory's children (level 3) follow it the
  // same way; pre-RUN-31 the parent column is missing → [] and no third
  // dropdown renders. An invalid pick (category switched) clears itself.
  useEffect(() => {
    let cancelled = false;
    fetchSubcategories(category, subcategory).then((list) => {
      if (cancelled) return;
      setSubSubcategories(list);
      setSubsubcategory((cur) => (list.includes(cur) ? cur : ""));
    });
    return () => {
      cancelled = true;
    };
  }, [category, subcategory]);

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
        // Wave 2 — the ad's saved spec values (RUN-22); a missing
        // table just leaves them empty (fetch returns null).
        fetchListingValues(listingId).then((vals) => {
          if (!cancelled && vals) setOriginalValues(vals);
        });
        setTitle(data.title);
        setPrice(data.price == null ? "" : String(data.price));
        setCategory(data.category);
        setDescription(data.description ?? "");
        const { city: c, state: s } = parseLocation(data.location, statesRef.current);
        setCity(c);
        setState(s);
        // Legacy pre-RUN-19 rows still say "new"/"used" — normalize so the
        // matching pill is pre-selected instead of forcing a re-pick.
        setCondition(normalizeCondition(data.condition) ?? "");
        setDealType(data.deal_type ?? "sale");
        // RUN-24/25 — absent on pre-RUN rows (defaults: blank / Negotiable).
        setSubcategory(data.subcategory ?? "");
        // RUN-31 — absent on pre-RUN-31 rows (blank = no level-3 pick).
        setSubsubcategory(data.sub_subcategory ?? "");
        setPriceType(data.price_type === "fixed" ? "fixed" : "negotiable");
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
    setNewCoverIdx((c) => {
      if (c === null) return null;
      if (c === index) return null; // the cover itself went away
      return c > index ? c - 1 : c; // the rest shifted left
    });
    setError(null);
    setNotice(null);
  }

  // Cover choice: any photo on the ad can be it — existing ones reorder
  // keptPaths, new ones pin themselves to the front of the saved order.
  function makeCoverKept(index: number) {
    if (index < 0) return;
    setKeptPaths((p) => {
      const next = [...p];
      const [chosen] = next.splice(index, 1);
      next.unshift(chosen);
      return next;
    });
    setNewCoverIdx(null); // kept photos lead the order again
  }

  function makeCoverNew(index: number) {
    if (index < 0) return;
    setNewCoverIdx(index);
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !existing) return;
    if (busyRef.current) return; // re-entry guard (double Enter / button spam)
    setError(null);
    setNotice(null);

    const parsedPrice = Number(price);
    // Sale ads must be priced; swap ads may leave cash empty (0026).
    // Empty is NOT a price: 0 must be typed (or picked via 🎁 Free), so
    // clearing the field can't quietly turn a paid ad into a free one.
    if (effectiveDeal === "sale") {
      if (
        price.trim() === "" ||
        !Number.isFinite(parsedPrice) ||
        parsedPrice < 0
      ) {
        setError("Please enter a valid price — use 🎁 Free for a giveaway.");
        return;
      }
    } else if (
      price.trim() !== "" &&
      (!Number.isFinite(parsedPrice) || parsedPrice < 0)
    ) {
      setError("Cash wanted must be 0 or more — leave it empty for a straight swap.");
      return;
    }
    // null in the row only for a swap with no cash asked — sale prices
    // are validated above (0 = free, shown as "Free" everywhere).
    const priceValue =
      effectiveDeal === "swap" && price.trim() === "" ? null : parsedPrice;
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
      setError("Please choose the condition: Brand New, Foreign Used or Locally Used.");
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
    // Wave 2 — required / numeric spec fields (RUN-22).
    if (attrDefs) {
      const valueFor = (a: CategoryAttribute) =>
        (attrValues[a.id] ?? originalValues[a.id] ?? "").trim();
      const missing = attrDefs.find((a) => a.required && !valueFor(a));
      if (missing) {
        setError(`Please fill in "${missing.name}".`);
        return;
      }
      const badNumber = attrDefs.find(
        (a) =>
          a.kind === "number" &&
          valueFor(a) !== "" &&
          !Number.isFinite(Number(valueFor(a))),
      );
      if (badNumber) {
        setError(`"${badNumber.name}" must be a number.`);
        return;
      }
    }

    setBusy(true);
    busyRef.current = true;
    try {
      // Watermark + compress the NEW photos for low-data mode (0026):
      // WebP at ~q0.8 capped to 1600px — existing ones stay as they are.
      const uploaded: string[] = [];
      for (const photo of newPhotos) {
        let watermarked: Blob;
        try {
          watermarked = await watermarkImage(
            photo.file,
            profileName || user.user_metadata?.name || "",
          );
        } catch {
          throw new Error(
            `Couldn't process "${photo.file.name}" — please use JPG or PNG photos.`,
          );
        }
        const { blob, ext } = await toWebp(watermarked);
        const path = `${user.id}/${crypto.randomUUID()}.${ext}`;
        const { error: uploadError } = await supabase.storage
          .from("listing-images")
          .upload(path, blob, {
            contentType:
              ext === "webp"
                ? "image/webp"
                : ext === "png"
                  ? "image/png"
                  : "image/jpeg",
            upsert: false,
          });
        if (uploadError) throw new Error(uploadError.message);
        uploaded.push(path);
      }

      // Cover: a pinned new photo leads the saved order (image_path =
      // finalPaths[0]); everything else keeps its relative place.
      const lead =
        newCoverIdx !== null && uploaded.length > 0
          ? [uploaded[Math.min(newCoverIdx, uploaded.length - 1)]]
          : [];
      const finalPaths = [
        ...lead,
        ...keptPaths,
        ...uploaded.filter((p) => !lead.includes(p)),
      ];
      const location = `${city.trim()}, ${state}`;

      const payload = {
        title: title.trim(),
        description: description.trim(),
        price: priceValue,
        category,
        location,
        image_path: finalPaths[0] ?? null, // legacy single-image column
        image_paths: finalPaths,
        condition: needsCondition ? condition : null,
        deal_type: effectiveDeal,
        property_type: isRealEstate ? propertyType : null,
        purpose: isRealEstate && purpose ? purpose : null,
        bedrooms: needsBedrooms ? Number(bedrooms) : null,
        // RUN-24/25 — blank sub = "None" (back under All on browse)
        subcategory: subcategory || null,
        // RUN-31 — blank detail = listed under the level-2 chip only
        sub_subcategory: subsubcategory || null,
        price_type: priceType,
      };

      let { error: updateError } = await supabase
        .from("listings")
        .update(payload)
        .eq("id", listingId)
        .eq("user_id", user.id);

      // RUN-31 not applied yet: drop just this column and retry — every
      // other newer field (condition, deal type…) stays.
      if (updateError && /sub_subcategory/.test(updateError.message)) {
        const withoutLevel3: Record<string, unknown> = { ...payload };
        delete withoutLevel3.sub_subcategory;
        ({ error: updateError } = await supabase
          .from("listings")
          .update(withoutLevel3)
          .eq("id", listingId)
          .eq("user_id", user.id));
      }

      // Graceful fallback: before RUN-19 the deal_type column (and the
      // new condition values) don't exist — save everything else.
      // RUN-24/25 same story for price_type / subcategory.
      if (
        updateError &&
        /(deal_type|listings_condition_check|price_type|subcategory)/.test(
          updateError.message,
        )
      ) {
        const legacyPayload: Record<string, unknown> = { ...payload };
        delete legacyPayload.deal_type;
        delete legacyPayload.condition;
        delete legacyPayload.price_type;
        delete legacyPayload.subcategory;
        ({ error: updateError } = await supabase
          .from("listings")
          .update(legacyPayload)
          .eq("id", listingId)
          .eq("user_id", user.id));
      }
      if (updateError) {
        // Pure swap before RUN-19: price is still NOT NULL there. Say so
        // in plain words instead of leaking a column name.
        if (effectiveDeal === "swap" && /price/.test(updateError.message)) {
          throw new Error(
            "Swap ads need one small database update that hasn't been applied yet — please try again in a few minutes.",
          );
        }
        throw new Error(updateError.message);
      }

      // Wave 2 — profile phone (RUN-21) + spec values (RUN-22): saved
      // with the ad. Best effort — neither blocks the save itself, and
      // pre-RUN the phone update errors into the void (no column yet).
      const trimmedPhone = phone.trim();
      if (trimmedPhone !== (profilePhone ?? "")) {
        await supabase
          .from("profiles")
          .update({ phone: trimmedPhone || null })
          .eq("id", user.id);
      }
      if (attrDefs && attrDefs.length > 0) {
        const finalValues: Record<string, string> = {};
        for (const a of attrDefs) {
          const v = (attrValues[a.id] ?? originalValues[a.id] ?? "").trim();
          if (v) finalValues[a.id] = v;
        }
        await saveListingValues(listingId, finalValues);
      }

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

      // Saved — drop the frozen "Saving…" state BEFORE navigating so
      // a back-button can never restore it (same fix as the post page).
      busyRef.current = false;
      setBusy(false);
      router.push("/my-ads");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      busyRef.current = false;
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
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
          Edit your ad
        </h1>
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
        {/* 0026 — Sell | Swap (goods only; property is always a sale) */}
        {!isRealEstate && (
          <div>
            <p className="text-sm font-medium">Deal type *</p>
            <div className="mt-1.5 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setDealType("sale")}
                aria-pressed={dealType === "sale"}
                className={`rounded-xl border p-3 text-left transition ${
                  dealType === "sale"
                    ? "border-emerald-500 bg-emerald-50 ring-2 ring-emerald-500/20"
                    : "border-zinc-200 bg-white hover:border-emerald-300"
                }`}
              >
                <span className="block text-sm font-bold text-zinc-900">
                  🏷️ Sell
                </span>
                <span className="mt-0.5 block text-xs text-zinc-500">
                  Buyers pay your price
                </span>
              </button>
              <button
                type="button"
                onClick={() => setDealType("swap")}
                aria-pressed={dealType === "swap"}
                className={`rounded-xl border p-3 text-left transition ${
                  dealType === "swap"
                    ? "border-emerald-500 bg-emerald-50 ring-2 ring-emerald-500/20"
                    : "border-zinc-200 bg-white hover:border-emerald-300"
                }`}
              >
                <span className="block text-sm font-bold text-zinc-900">
                  🔁 Swap
                </span>
                <span className="mt-0.5 block text-xs text-zinc-500">
                  Trade it — cash on top optional
                </span>
              </button>
            </div>
          </div>
        )}

        <label className="text-sm font-medium">
          Title *
          <input
            type="text"
            required
            maxLength={100}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. iPhone 13 — 128GB, excellent condition"
            className="field field-lg mt-1"
          />
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="text-sm font-medium">
            <label htmlFor="edit-price" className="block">
              {effectiveDeal === "swap" ? (
                <>
                  Cash wanted (₦){' '}
                  <span className="font-normal text-zinc-500">— optional</span>
                </>
              ) : (
                <>Price (₦) *</>
              )}
              <input
                id="edit-price"
                type="number"
                required={effectiveDeal === "sale"}
                min={0}
                step="1"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder={
                  effectiveDeal === "swap" ? "0 or empty = straight swap" : "0 for free"
                }
                className="field field-lg mt-1"
              />
            </label>
            {/* Craigslist-style giveaway: one tap writes 0, the ad then
                reads "Free" everywhere. Sale ads only. */}
            {effectiveDeal === "sale" && (
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPrice(isFree ? "" : "0")}
                  aria-pressed={isFree}
                  className={`rounded-full border px-3 py-1 text-xs font-bold transition ${
                    isFree
                      ? "border-emerald-500 bg-emerald-50 text-emerald-700 ring-2 ring-emerald-500/20"
                      : "border-zinc-200 bg-white text-zinc-600 hover:border-emerald-300 hover:text-emerald-700"
                  }`}
                >
                  🎁 Free
                </button>
                {isFree && (
                  <span className="text-xs font-medium text-emerald-600">
                    This ad will show as <strong>Free</strong>
                  </span>
                )}
              </div>
            )}
          </div>
          <label className="text-sm font-medium">
            Category *
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="field field-lg mt-1"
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

        {/* RUN-25 — subcategory is optional here (legacy ads never had
            one); blank keeps the ad under All on browse. */}
        {subcategories.length > 0 && (
          <label className="text-sm font-medium">
            Subcategory
            <select
              value={subcategory}
              onChange={(e) => setSubcategory(e.target.value)}
              className="field field-lg mt-1"
            >
              <option value="">None</option>
              {subcategories.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
        )}

        {/* RUN-31 — level-3 detail (optional here, like level 2: legacy
            ads never had one; blank keeps it under the level-2 chip). */}
        {subSubcategories.length > 0 && (
          <label className="text-sm font-medium">
            Subcategory detail
            <select
              value={subsubcategory}
              onChange={(e) => setSubsubcategory(e.target.value)}
              className="field field-lg mt-1"
            >
              <option value="">None</option>
              {subSubcategories.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
        )}

        {/* RUN-24 — how firm the price is (Negotiable preselected);
            swaps have no price to be firm about, and neither does a
            free ad (nothing to negotiate). */}
        {effectiveDeal !== "swap" && Number(price) > 0 && (
          <div>
            <p className="text-sm font-medium">Price type</p>
            <div className="mt-1.5 grid gap-2 sm:grid-cols-2">
              {PRICE_TYPES.map((t) => {
                const on = priceType === t.value;
                return (
                  <label
                    key={t.value}
                    className={`cursor-pointer rounded-xl border p-3 transition focus-within:ring-2 focus-within:ring-emerald-500/40 ${
                      on
                        ? "border-emerald-500 bg-emerald-50 ring-2 ring-emerald-500/20"
                        : "border-zinc-200 bg-white hover:border-emerald-300"
                    }`}
                  >
                    <input
                      type="radio"
                      name="priceType"
                      value={t.value}
                      checked={on}
                      onChange={() => setPriceType(t.value)}
                      className="sr-only"
                    />
                    <span className="block text-sm font-bold text-zinc-900">
                      {t.label}
                    </span>
                    <span className="mt-0.5 block text-xs text-zinc-500">
                      {t.hint}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {needsCondition && (
          <div>
            <p className="text-sm font-medium">Condition *</p>
            <div className="mt-1.5 grid gap-2 sm:grid-cols-3">
              {CONDITIONS.map((c) => {
                const on = condition === c.value;
                return (
                  <label
                    key={c.value}
                    className={`cursor-pointer rounded-xl border p-3 transition focus-within:ring-2 focus-within:ring-emerald-500/40 ${
                      on
                        ? "border-emerald-500 bg-emerald-50 ring-2 ring-emerald-500/20"
                        : "border-zinc-200 bg-white hover:border-emerald-300"
                    }`}
                  >
                    <input
                      type="radio"
                      name="condition"
                      value={c.value}
                      checked={on}
                      onChange={() => setCondition(c.value)}
                      className="sr-only"
                    />
                    <span className="block text-sm font-bold text-zinc-900">
                      {c.label}
                    </span>
                    <span className="mt-0.5 block text-xs text-zinc-500">
                      {c.hint}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {/* Real Estate: property-specific fields (instead of New/Used) */}
        {isRealEstate && (
          <div className="grid gap-4 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 sm:grid-cols-3">
            <label className="text-sm font-medium">
              Property type *
              <select
                value={propertyType}
                onChange={(e) => setPropertyType(e.target.value)}
                className="field field-lg mt-1"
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
                className="field field-lg mt-1"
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
                  className="field field-lg mt-1"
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

        {/* Wave 2 — the category's spec fields (RUN-22); nothing
            renders before the admin defines any. */}
        {attrDefs && attrDefs.length > 0 && (
          <div className="grid gap-4 rounded-xl border border-sky-200 bg-sky-50/50 p-4 sm:grid-cols-2">
            <p className="text-sm font-medium text-sky-800 sm:col-span-2">
              📋 Specifications
            </p>
            {attrDefs.map((a) => {
              // RUN-33 — Model stays locked until Make is picked, then
              // lists only that make's models. The saved ad's values
              // count as held, so read them as well as the live ones.
              const view = specFieldView(
                a,
                { ...originalValues, ...attrValues },
                attrDefs,
              );
              return (
                <label key={a.id} className="text-sm font-medium">
                  {a.name}
                  {a.required ? " *" : ""}
                  {a.kind === "select" ? (
                    <select
                      value={attrValues[a.id] ?? originalValues[a.id] ?? ""}
                      disabled={view.locked}
                      onChange={(e) =>
                        setAttrValues((v) =>
                          applyAttributeValue(
                            attrDefs,
                            a,
                            e.target.value,
                            v,
                            originalValues,
                          ),
                        )
                      }
                      className="field field-lg mt-1"
                    >
                      <option value="">
                        {view.locked && view.parentName
                          ? `Choose ${view.parentName} first…`
                          : "Choose…"}
                      </option>
                      {view.options.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type={a.kind === "number" ? "number" : "text"}
                      inputMode={a.kind === "number" ? "decimal" : undefined}
                      value={attrValues[a.id] ?? originalValues[a.id] ?? ""}
                      onChange={(e) =>
                        setAttrValues((v) =>
                          applyAttributeValue(
                            attrDefs,
                            a,
                            e.target.value,
                            v,
                            originalValues,
                          ),
                        )
                      }
                      placeholder={a.kind === "number" ? "e.g. 5000" : ""}
                      className="field field-lg mt-1"
                    />
                  )}
                </label>
              );
            })}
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
              className="field field-lg mt-1"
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
              className="field field-lg mt-1"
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
            className="field field-lg mt-1"
          />
        </label>

        {/* Wave 2 — optional contact phone (RUN-21): buyers reveal it
            behind "Show contact" and call back; empty = chat-only. */}
        <label className="text-sm font-medium">
          Contact phone (optional)
          <input
            type="tel"
            inputMode="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="0801 234 5678"
            className="field field-lg mt-1"
          />
          <span className="mt-1 block text-xs text-zinc-500">
            Buyers see it behind a &quot;Show contact&quot; button on your ad —
            leave empty to stay chat-only.
          </span>
        </label>

        <div>
          <p className="text-sm font-medium">
            Photos *{" "}
            <span className="font-normal text-zinc-500">
              (at least {MIN_PHOTOS}, up to {MAX_PHOTOS})
            </span>
          </p>
          <p className="mt-0.5 text-xs text-zinc-500">
            Tap ⭐ Make cover on any photo to choose the cover. New photos
            get a centred <strong>Posted on Tonlists</strong> mark with your
            name, and any picture uploaded before — by you or anyone else —
            is rejected.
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
                {i === 0 && newCoverIdx === null ? (
                  <span className="absolute bottom-1 left-1 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                    Cover
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => makeCoverKept(i)}
                    aria-label={`Make existing photo ${i + 1} the cover`}
                    className="absolute bottom-1 left-1 rounded bg-zinc-900/75 px-1.5 py-0.5 text-[10px] font-semibold text-white hover:bg-zinc-900"
                  >
                    ⭐ Make cover
                  </button>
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
                {newCoverIdx === i ||
                (newCoverIdx === null &&
                  keptPaths.length === 0 &&
                  i === 0) ? (
                  <span className="absolute bottom-1 left-1 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                    Cover
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => makeCoverNew(i)}
                    aria-label={`Make new photo ${i + 1} the cover`}
                    className="absolute bottom-1 left-1 rounded bg-zinc-900/75 px-1.5 py-0.5 text-[10px] font-semibold text-white hover:bg-zinc-900"
                  >
                    ⭐ Make cover
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}

        <div className="flex gap-3">
          <button
            type="submit"
            disabled={busy}
            className="btn btn-primary disabled:opacity-60"
          >
            {busy ? "Saving…" : "Save changes"}
          </button>
          <Link href="/my-ads" className="btn btn-ghost">
            Cancel
          </Link>
        </div>
      </form>
    </div>
  );
}
