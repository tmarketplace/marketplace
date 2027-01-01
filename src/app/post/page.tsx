"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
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
  clearPostDraft,
  readPostDraft,
  writePostPhotos,
  writePostScalars,
} from "@/lib/postDraft";
import {
  CONDITIONS,
  PRICE_TYPES,
  conditionLabel,
  formatPrice,
  type ConditionValue,
} from "@/lib/listings";
import {
  fetchCategoryAttributes,
  saveListingValues,
  specFieldView,
  applyAttributeValue,
  type CategoryAttribute,
} from "@/lib/attributes";
import {
  koboToNaira,
  postingState,
  startCheckout,
  type PostingState,
} from "@/lib/payments";
import PaymentReturn from "@/components/PaymentReturn";

const MAX_PHOTOS = 8;
const MIN_PHOTOS = 2;
const MAX_PHOTO_MB = 5;

type PhotoItem = {
  id: string; // stable key for draft persistence
  file: File;
  hash: string; // "" = could not hash → duplicate check skipped
  preview: string;
};

const STEPS = [
  { label: "Details" },
  { label: "Photos" },
  { label: "Location" },
  { label: "Review" },
] as const;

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

function PreviewCard({
  title,
  price,
  condition,
  dealType,
  purpose,
  image,
  location,
}: {
  title: string;
  price: string;
  condition: "" | ConditionValue;
  dealType: "sale" | "swap";
  purpose: "" | "sale" | "rent";
  image: string | null;
  location: string;
}) {
  const parsed = Number(price);
  const hasPrice =
    price.trim() !== "" && Number.isFinite(parsed) && parsed >= 0;
  // Swap ads lead with the deal, not a naira figure (0026).
  const priceLabel =
    dealType === "swap"
      ? hasPrice && parsed > 0
        ? `Swap · +${formatPrice(parsed)}`
        : "Swap"
      : hasPrice
        ? formatPrice(parsed)
        : "—";

  const badgeText =
    dealType === "swap"
      ? "Swap"
      : conditionLabel(condition) ??
        (purpose === "rent"
          ? "For Rent"
          : purpose === "sale"
            ? "For Sale"
            : null);
  const badgeClass =
    condition === "foreign_used"
      ? "bg-sky-600 text-white"
      : condition === "locally_used"
        ? "bg-zinc-900/80 text-white"
        : condition === "brand_new"
          ? "bg-emerald-600 text-white"
          : purpose === "rent"
            ? "bg-amber-500 text-white"
            : "bg-emerald-600 text-white";

  return (
    <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-md">
      <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden bg-zinc-100">
        {image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={image} alt="" className="h-full w-full object-cover" />
        ) : (
          <span className="text-3xl">🏷️</span>
        )}
        {badgeText && (
          <span
            className={`absolute left-2 top-2 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${badgeClass}`}
          >
            {badgeText}
          </span>
        )}
      </div>
      <div className="p-3">
        <p className="text-base font-semibold text-emerald-700">
          {priceLabel}
          {purpose === "rent" && hasPrice && parsed > 0 && (
            <span className="text-xs font-medium text-zinc-500"> /yr</span>
          )}
        </p>
        <p className="mt-1 line-clamp-2 text-sm font-medium text-zinc-900">
          {title.trim() || "Your ad title will appear here"}
        </p>
        <p className="mt-2 text-xs text-zinc-500">
          {location ? `${location} · ` : ""}Just now
        </p>
      </div>
    </div>
  );
}

export default function PostPage() {
  const { user, loading } = useAuth();
  const router = useRouter();

  const [title, setTitle] = useState("");
  const [price, setPrice] = useState("");
  const [category, setCategory] = useState<string>(FALLBACK_CATEGORIES[0].name);
  const [state, setState] = useState<string>("");
  const [city, setCity] = useState("");
  const [condition, setCondition] = useState<"" | ConditionValue>("");
  // 0026 — Sell | Swap toggle (goods only; property is always a sale).
  const [dealType, setDealType] = useState<"sale" | "swap">("sale");
  // RUN-25 — subcategory (dropdown only when the category has rows,
  // REQUIRED on this form) + RUN-24 — price type, Negotiable
  // preselected.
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
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // C2/C4 — the money gate (0015). At launch every price is ₦0 and the
  // allowance unlimited, so the banners below show the green "free to
  // post" line; once prices are raised they offer the exact checkout
  // needed and the submit path refuses to upload photos before the
  // fee/allowance is settled.
  const [gate, setGate] = useState<PostingState | null>(null);
  const [pack, setPack] = useState<{ size: number; kobo: number } | null>(null);
  const [gateBusy, setGateBusy] = useState(false);

  // Step-4 publish choice (C1 checkout path) — Free is PRESELECTED
  // (Tony, 29 Dec: "when you reach the stage of publish automatic
  // free post should be selected but still have option to upgrade"),
  // so Publish works immediately; ⭐ Feature stays one click away and
  // picking free never locks out the promo (the Feature button stays
  // on My ads / the listing page). The price rides along with the
  // pack price from the public row.
  const [promo, setPromo] = useState<"free" | "feature" | null>("free");
  const [featuredKobo, setFeaturedKobo] = useState<number | null>(null);
  // 0018 tiers for the review-page duration dropdown (Tony, 29 Dec:
  // "start with the lowest which is 7 days"). Null until the prices
  // load — and permanently on pre-RUN-11 databases — so the review
  // step keeps showing the single 30-day option as before.
  const [featuredTiers, setFeaturedTiers] = useState<
    { days: number; kobo: number }[] | null
  >(null);
  const [promoDays, setPromoDays] = useState(7);

  // What the dropdown is on right now — falls back to the 30-day
  // price when the tiers haven't loaded.
  const featureDays =
    featuredTiers?.find((t) => t.days === promoDays)?.days ?? 30;
  const featureKobo =
    featuredTiers?.find((t) => t.days === promoDays)?.kobo ?? featuredKobo;

  const refreshGate = useCallback(async () => {
    const g = await postingState(category);
    setGate(g);
    return g;
  }, [category]);

  useEffect(() => {
    if (!user) return;
    (async () => {
      await refreshGate();
    })();
  }, [user, refreshGate]);

  // Pack price (public row) — only ever shown when the free allowance is gone.
  // The featured price rides along for the step-4 promo choice.
  useEffect(() => {
    let cancelled = false;
    supabase
      .from("premium_settings")
      .select(
        "pack_size, pack_kobo, featured_kobo, featured_7_kobo, featured_14_kobo",
      )
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled || !data) return;
        setPack({ size: Number(data.pack_size), kobo: Number(data.pack_kobo) });
        setFeaturedKobo(Number(data.featured_kobo));
        // Tier columns exist since RUN-11 (0018); without them the
        // review step keeps the single 30-day option.
        if (
          !error &&
          data.featured_7_kobo !== null &&
          data.featured_7_kobo !== undefined
        ) {
          setFeaturedTiers([
            { days: 7, kobo: Number(data.featured_7_kobo) },
            { days: 14, kobo: Number(data.featured_14_kobo) },
            { days: 30, kobo: Number(data.featured_kobo) },
          ]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false); // re-entry guard while publishing
  const [resumed, setResumed] = useState(false); // a saved draft was restored
  const [locating, setLocating] = useState(false);
  const [locMsg, setLocMsg] = useState<string | null>(null);
  const [step, setStep] = useState(0);

  // Catalog (categories + states) from the database, with the original
  // hardcoded lists as fallback until migration 0012 has run.
  const [categories, setCategories] = useState<CatalogCategory[]>(
    FALLBACK_CATEGORIES,
  );
  const [states, setStates] = useState<string[]>(FALLBACK_STATES);
  // Cities per state (migration 0014) — powers the city dropdown on step 3.
  const [citiesByState, setCitiesByState] = useState<Record<string, string[]>>(
    {},
  );
  // User picked "Other (type it in)" — or geolocation found a town that
  // isn't in the seed list — so the free-text box is shown instead.
  const [cityOther, setCityOther] = useState(false);

  // Wave 2 — optional contact phone (RUN-21), profile-level: prefilled
  // from the profile, saved with the publish. Empty = chat-only.
  const [phone, setPhone] = useState("");
  const [profilePhone, setProfilePhone] = useState<string | null>(null);
  // Watermark badge (1 Jan): the seller's name under "Posted on Tonlists".
  const [profileName, setProfileName] = useState<string>("");
  // Wave 2 — the specs system (RUN-22): the chosen category's fields
  // and what the seller typed. null defs = no RUN-22 / no fields yet.
  const [attrDefs, setAttrDefs] = useState<CategoryAttribute[] | null>(null);
  const [attrValues, setAttrValues] = useState<Record<string, string>>({});

  const stateTouched = useRef(false); // user picked a state manually
  const geoTried = useRef(false);
  const statesRef = useRef<string[]>(FALLBACK_STATES);

  // Draft persistence (resume rule): restore attempt finished / was
  // applied, which category the typed spec values belong to, and the
  // debounced save timers.
  const draftReady = useRef(false);
  const draftApplied = useRef(false);
  const attrOwner = useRef(FALLBACK_CATEGORIES[0].name);
  const subOwner = useRef(FALLBACK_CATEGORIES[0].name);
  const scalarsTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const photosTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const needsCondition = categoryNeedsCondition(categories, category);
  const isRealEstate = isPropertyCategory(categories, category);
  const needsBedrooms =
    isRealEstate && propertyType !== "" && propertyType !== "Land";
  // Property can never be swapped — derived (no effect) so switching
  // categories mid-wizard never fights a stored toggle value.
  const effectiveDeal: "sale" | "swap" = isRealEstate ? "sale" : dealType;
  // A sale ad priced at 0 is a giveaway — it renders "Free" everywhere,
  // so the form must not offer a Negotiable/Fixed choice for it either.
  const isFree = effectiveDeal === "sale" && price.trim() !== "" && Number(price) === 0;

  // Redirect guests to the login page
  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);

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
        // A restored draft's own phone wins over the profile prefill.
        if (!draftApplied.current) setPhone(data.phone);
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  // Load categories + states from the database (RLS only exposes active
  // rows; errors fall back to the hardcoded lists so the form always works).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [cats, regs, cityRows] = await Promise.all([
        supabase.from("categories").select("*").order("sort_order").order("name"),
        supabase.from("regions").select("*").order("sort_order").order("name"),
        supabase.from("cities").select("name, active, regions(name)").order("name"),
      ]);
      if (cancelled) return;
      if (!cats.error && cats.data && cats.data.length > 0) {
        const list = cats.data.filter((c) => c.active);
        setCategories(list);
        setCategory((prev) =>
          list.some((c) => c.name === prev) ? prev : list[0].name,
        );
        // Wave 2 — "Post an ad like this" (/post?category=X) preselects
        // the category; an unknown name keeps the default like above.
        const wanted = new URLSearchParams(window.location.search).get(
          "category",
        );
        if (wanted && list.some((c) => c.name === wanted)) setCategory(wanted);
      }
      if (!regs.error && regs.data && regs.data.length > 0) {
        const list = regs.data.filter((r) => r.active).map((r) => r.name);
        setStates(list);
        statesRef.current = list;
      }
      if (!cityRows.error && cityRows.data) {
        const map: Record<string, string[]> = {};
        for (const row of cityRows.data) {
          const raw = row.regions;
          const st = Array.isArray(raw)
            ? (raw[0]?.name as string | undefined)
            : (raw as { name?: string } | null)?.name;
          if (!row.active || !st) continue;
          (map[st] ??= []).push(row.name);
        }
        setCitiesByState(map);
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

  // Wave 2 — spec fields follow the chosen category (RUN-22), and the
  // typed values reset with them — they belong to the old category's
  // fields. Pre-RUN-22 the fetch returns null and nothing renders.
  // A restored draft sets attrOwner to its own category first, so its
  // saved values survive this run instead of being wiped.
  useEffect(() => {
    let cancelled = false;
    fetchCategoryAttributes(category).then((defs) => {
      if (cancelled) return;
      setAttrDefs(defs);
      if (attrOwner.current !== category) {
        attrOwner.current = category;
        setAttrValues({});
      }
    });
    return () => {
      cancelled = true;
    };
  }, [category]);

  // RUN-25 — the chosen category's subcategories follow it (the table
  // doesn't exist pre-RUN-25 → [] and no dropdown renders). A restored
  // draft's own subcategory survives; one that doesn't belong to the
  // newly picked category clears itself.
  useEffect(() => {
    let cancelled = false;
    fetchSubcategories(category).then((list) => {
      if (cancelled) return;
      setSubcategories(list);
      if (subOwner.current !== category) {
        subOwner.current = category;
        setSubcategory((cur) => (list.includes(cur) ? cur : ""));
      }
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

  // Resume rule (Tony, 29 Dec): an incomplete post is saved and comes
  // back — fields and photos — while a completed one never does (its
  // draft is cleared on publish). Restores once per visit; a
  // "?category=" visit (Post-ad-like-this) starts fresh and leaves the
  // stored draft alone.
  useEffect(() => {
    if (!user || draftReady.current) return;
    draftReady.current = true;
    let alive = true;
    void readPostDraft().then((draft) => {
      if (!alive || !draft) return;
      const s = draft.scalars;
      const hasContent =
        s.title.trim() !== "" ||
        s.price.trim() !== "" ||
        s.description.trim() !== "" ||
        s.state !== "" ||
        s.city.trim() !== "" ||
        draft.photos.length > 0;
      if (!hasContent) {
        void clearPostDraft();
        return;
      }
      if (new URLSearchParams(window.location.search).has("category")) {
        return; // explicit new flow — don't hijack it
      }

      draftApplied.current = true;
      stateTouched.current = s.state !== "";
      attrOwner.current = s.category;
      setTitle(s.title);
      setPrice(s.price);
      setCategory(s.category);
      setState(s.state);
      setCity(s.city);
      setCityOther(s.cityOther);
      setCondition(s.condition as "" | ConditionValue);
      setDealType(s.dealType === "swap" ? "swap" : "sale");
      // Old drafts (pre-RUN-24/25/31) lack these — default them.
      setSubcategory(s.subcategory ?? "");
      setSubsubcategory(s.subsubcategory ?? "");
      setPriceType(s.priceType === "fixed" ? "fixed" : "negotiable");
      setPropertyType(s.propertyType);
      setPurpose(s.purpose);
      setBedrooms(s.bedrooms);
      setDescription(s.description);
      setPhone(s.phone);
      setPromo(s.promo === "feature" ? "feature" : "free");
      setPromoDays(s.promoDays === 14 || s.promoDays === 30 ? s.promoDays : 7);
      setAttrValues(s.attrValues ?? {});
      setStep(Math.max(0, Math.min(STEPS.length - 1, s.step ?? 0)));
      setPhotos((prev) => {
        prev.forEach((p) => URL.revokeObjectURL(p.preview));
        return draft.photos.map((p) => {
          const raw = p.file as Blob;
          return {
            id: p.id,
            // File survives the IndexedDB round trip; rebuild defensively
            // in case storage handed back a plain Blob.
            file:
              raw instanceof File
                ? raw
                : new File([raw], "photo.jpg", {
                    type: raw.type || "image/jpeg",
                  }),
            hash: p.hash,
            preview: URL.createObjectURL(raw),
          };
        });
      });
      setResumed(true);
    });
    return () => {
      alive = false;
    };
  }, [user]);

  // Autosave (debounced): store the in-progress post on every edit and
  // drop it once there's nothing left to resume. Skipped until the
  // restore attempt above has run, so a pristine mount can't wipe the
  // stored draft before it's read.
  useEffect(() => {
    if (!draftReady.current || !user) return;
    const hasContent =
      title.trim() !== "" ||
      price.trim() !== "" ||
      description.trim() !== "" ||
      photos.length > 0 ||
      state !== "" ||
      city.trim() !== "" ||
      condition !== "" ||
      propertyType !== "" ||
      purpose !== "" ||
      bedrooms !== "" ||
      Object.values(attrValues).some((v) => v.trim() !== "") ||
      (phone.trim() !== "" && phone.trim() !== (profilePhone ?? "").trim());
    if (scalarsTimer.current) clearTimeout(scalarsTimer.current);
    scalarsTimer.current = setTimeout(() => {
      if (!hasContent) {
        void clearPostDraft();
        return;
      }
      void writePostScalars({
        step,
        title,
        price,
        category,
        subcategory,
        subsubcategory,
        priceType,
        state,
        city,
        cityOther,
        condition,
        dealType,
        propertyType,
        purpose,
        bedrooms,
        description,
        phone,
        promo: promo === "feature" ? "feature" : "free",
        promoDays,
        attrValues,
      });
    }, 600);
    return () => {
      if (scalarsTimer.current) clearTimeout(scalarsTimer.current);
    };
  }, [
    user,
    step,
    title,
    price,
    category,
    subcategory,
    subsubcategory,
    priceType,
    state,
    city,
    cityOther,
    condition,
    dealType,
    propertyType,
    purpose,
    bedrooms,
    description,
    phone,
    profilePhone,
    promo,
    promoDays,
    attrValues,
    photos,
  ]);

  // Photos are stored only when the set itself changes — typing never
  // rewrites the file blobs.
  useEffect(() => {
    if (!draftReady.current || !user) return;
    if (photosTimer.current) clearTimeout(photosTimer.current);
    photosTimer.current = setTimeout(() => {
      void writePostPhotos(
        photos.map((p) => ({ id: p.id, hash: p.hash, file: p.file })),
      );
    }, 600);
    return () => {
      if (photosTimer.current) clearTimeout(photosTimer.current);
    };
  }, [user, photos]);

  // Browser back/forward can restore this page from the bfcache with
  // the publish button frozen mid-flight — always come back usable.
  useEffect(() => {
    const onPageShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      busyRef.current = false;
      setBusy(false);
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  // Don't let a refresh or tab close silently eat an upload that's
  // mid-publish (the browser asks first).
  useEffect(() => {
    if (!busy) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [busy]);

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

      added.push({
        id: crypto.randomUUID(),
        file,
        hash,
        preview: URL.createObjectURL(file),
      });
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

  // Cover choice (Tony, 29 Dec): any photo can become the cover —
  // moving it to the front, which is what publish stores first.
  function makeCover(index: number) {
    if (index <= 0) return;
    setPhotos((p) => {
      const next = [...p];
      const [chosen] = next.splice(index, 1);
      next.unshift(chosen);
      return next;
    });
  }

  function validateStep(s: number): string | null {
    if (s === 0) {
      const parsedPrice = Number(price);
      if (title.trim().length < 3) {
        return "Title must be at least 3 characters.";
      }
      // Sale ads must be priced; swap ads may leave cash empty (0026).
      if (effectiveDeal === "sale") {
        if (
          price.trim() === "" ||
          !Number.isFinite(parsedPrice) ||
          parsedPrice < 0
        ) {
          return "Please enter a valid price.";
        }
      } else if (
        price.trim() !== "" &&
        (!Number.isFinite(parsedPrice) || parsedPrice < 0)
      ) {
        return "Cash wanted must be 0 or more — leave it empty for a straight swap.";
      }
      if (needsCondition && !condition) {
        return "Please choose the condition: Brand New, Foreign Used or Locally Used.";
      }
      // RUN-25 — when the category has subcategories, one is required.
      if (subcategories.length > 0 && !subcategory) {
        return "Please choose a subcategory.";
      }
      // RUN-31 — when the subcategory has children, one is required.
      if (subSubcategories.length > 0 && !subsubcategory) {
        return "Please choose a subcategory detail.";
      }
      if (isRealEstate && !propertyType) {
        return "Please choose the property type (apartment, duplex, land…).";
      }
      if (isRealEstate && !purpose) {
        return "Please choose For Sale or For Rent.";
      }
      if (needsBedrooms && !bedrooms) {
        return "Please choose the number of bedrooms.";
      }
      if (!description.trim()) {
        return "Please add a description.";
      }
      // Wave 2 — required / numeric spec fields (RUN-22) join the
      // other step-0 requirements.
      if (attrDefs) {
        const missing = attrDefs.find(
          (a) => a.required && !(attrValues[a.id] ?? "").trim(),
        );
        if (missing) return `Please fill in "${missing.name}".`;
        const badNumber = attrDefs.find(
          (a) =>
            a.kind === "number" &&
            (attrValues[a.id] ?? "").trim() !== "" &&
            !Number.isFinite(Number(attrValues[a.id])),
        );
        if (badNumber) return `"${badNumber.name}" must be a number.`;
      }
      return null;
    }
    if (s === 1) {
      if (photos.length < MIN_PHOTOS) {
        return `Please upload at least ${MIN_PHOTOS} photos.`;
      }
      return null;
    }
    if (s === 2) {
      if (!state) return "Please choose your state.";
      if (!city.trim()) return "Please enter your city / town.";
      return null;
    }
    return null;
  }

  function scrollTop() {
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  function goNext() {
    setError(null);
    setNotice(null);
    const msg = validateStep(step);
    if (msg) {
      setError(msg);
      return;
    }
    setStep((v) => Math.min(STEPS.length - 1, v + 1));
    scrollTop();
  }

  function goBack() {
    setError(null);
    setNotice(null);
    setStep((v) => Math.max(0, v - 1));
    scrollTop();
  }

  function goToStep(target: number) {
    setError(null);
    setNotice(null);
    setStep(target);
    scrollTop();
  }

  // Wipes the wizard back to a fresh post (resume banner included).
  function resetWizard() {
    const freshCategory = categories[0]?.name ?? FALLBACK_CATEGORIES[0].name;
    for (const p of photos) URL.revokeObjectURL(p.preview);
    setTitle("");
    setPrice("");
    setCategory(freshCategory);
    setSubcategory("");
    setSubsubcategory("");
    setSubSubcategories([]);
    setPriceType("negotiable");
    setState("");
    setCity("");
    setCityOther(false);
    setCondition("");
    setDealType("sale");
    setPropertyType("");
    setPurpose("");
    setBedrooms("");
    setDescription("");
    setPhotos([]);
    setPhone(profilePhone ?? "");
    setPromo("free");
    setPromoDays(7);
    setAttrValues({});
    attrOwner.current = freshCategory;
    subOwner.current = freshCategory;
    setStep(0);
    setError(null);
    setNotice(null);
    setResumed(false);
    stateTouched.current = false;
  }

  // Completed post → nothing carries over (Tony's rule): clear the
  // wizard AND the stored draft BEFORE any navigation, so a restored
  // back-page can never show a stuck "Publishing…" form again.
  function finishPublish() {
    busyRef.current = false;
    setBusy(false);
    resetWizard();
    void clearPostDraft();
  }

  // Resume banner action — throw the saved draft away and start clean.
  function startOver() {
    resetWizard();
    void clearPostDraft();
    scrollTop();
  }

  // C2 — pay the category's posting fee, then come back to this form.
  async function payFee() {
    setGateBusy(true);
    const result = await startCheckout({
      purpose: "post_fee",
      category,
      returnTo: "/post",
    });
    setGateBusy(false);
    if (result.status === "granted") {
      setNotice("✅ Posting fee covered — publish when ready.");
      await refreshGate();
    } else if (result.status !== "checkout") {
      setNotice(result.error);
    }
  }

  // C4 — buy a top-up pack (covers posts in any category).
  async function buyPack() {
    setGateBusy(true);
    const result = await startCheckout({
      purpose: "ad_allowance",
      returnTo: "/post",
    });
    setGateBusy(false);
    if (result.status === "granted") {
      setNotice("✅ Post pack added — you can publish now.");
      await refreshGate();
    } else if (result.status !== "checkout") {
      setNotice(result.error);
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    if (busyRef.current) return; // re-entry guard (double Enter / button spam)
    setError(null);
    setNotice(null);

    // The publish choice is required — Free is preselected, but
    // nothing goes out unless a choice exists (defence in depth
    // behind the Publish button).
    if (!promo) {
      setError(
        "Pick how you want to publish: Post for free or ⭐ Feature this ad.",
      );
      return;
    }

    const parsedPrice = Number(price);
    // Sale ads must be priced; swap ads may leave cash empty — null in
    // the row means "straight barter, nothing wanted on top" (0026).
    if (effectiveDeal === "sale") {
      if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
        setError("Please enter a valid price.");
        return;
      }
    } else if (
      price.trim() !== "" &&
      (!Number.isFinite(parsedPrice) || parsedPrice < 0)
    ) {
      setError("Cash wanted must be 0 or more — leave it empty for a straight swap.");
      return;
    }
    const priceValue =
      effectiveDeal === "swap" && price.trim() === ""
        ? null
        : parsedPrice;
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
      setError("Please choose the condition: Brand New, Foreign Used or Locally Used.");
      return;
    }
    // RUN-25 — same requirement as the step validator (defence in depth).
    if (subcategories.length > 0 && !subcategory) {
      setError("Please choose a subcategory.");
      return;
    }
    // RUN-31 — same requirement as the step validator (defence in depth).
    if (subSubcategories.length > 0 && !subsubcategory) {
      setError("Please choose a subcategory detail.");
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

    // Money gate (0015): checked BEFORE the photo uploads so nobody loses
    // work to a redirect. At launch every price is ₦0 and this always
    // passes; once prices are raised it routes through the shared checkout.
    const fresh = await refreshGate();
    if (fresh?.requires_payment) {
      const result = await startCheckout(
        fresh.fee_kobo > 0
          ? { purpose: "post_fee", category, returnTo: "/post" }
          : { purpose: "ad_allowance", returnTo: "/post" },
      );
      if (result.status === "granted") {
        setNotice("✅ Done — publish again to finish.");
      } else if (result.status !== "checkout") {
        setError(result.error);
      }
      return;
    }

    setBusy(true);
    busyRef.current = true;
    try {
      // Watermark every photo, then compress it for low-data mode (0026):
      // WebP at ~q0.8 capped to 1600px — ~80% smaller than the phone
      // JPEG. Falls back to the watermarked JPEG when the browser can't
      // encode WebP. First photo becomes the cover.
      const paths: string[] = [];
      for (const photo of photos) {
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
        paths.push(path);
      }

      const location = `${city.trim()}, ${state}`;

      const legacy = {
        user_id: user.id,
        title: title.trim(),
        description: description.trim(),
        price: priceValue,
        category,
        location,
        image_path: paths[0] ?? null,
      };

      const listingPayload = {
        ...legacy,
        image_paths: paths.length > 0 ? paths : null,
        condition: needsCondition ? condition : null,
        deal_type: effectiveDeal,
        property_type: isRealEstate ? propertyType : null,
        purpose: isRealEstate && purpose ? purpose : null,
        bedrooms: needsBedrooms ? Number(bedrooms) : null,
        // RUN-24/25 — null subcategory = listed under "All" on browse
        subcategory: subcategory || null,
        // RUN-31 — level-3 pick; null = listed under the level-2 chip
        sub_subcategory: subsubcategory || null,
        price_type: priceType,
      };
      let { data: inserted, error: insertError } = await supabase
        .from("listings")
        .insert(listingPayload)
        .select("id")
        .single();

      // RUN-31 not applied yet: drop just this column and retry — every
      // other newer field (photos, condition, deal type…) stays.
      if (insertError && /sub_subcategory/.test(insertError.message)) {
        const withoutLevel3: Record<string, unknown> = { ...listingPayload };
        delete withoutLevel3.sub_subcategory;
        ({ data: inserted, error: insertError } = await supabase
          .from("listings")
          .insert(withoutLevel3)
          .select("id")
          .single());
      }

      // Graceful fallback: if the latest migration hasn't been run yet, the
      // newer columns don't exist — save with the legacy single-image shape.
      if (
        insertError &&
        /(image_paths|condition|property_type|purpose|bedrooms|deal_type|price_type|subcategory)/.test(
          insertError.message,
        )
      ) {
        ({ data: inserted, error: insertError } = await supabase
          .from("listings")
          .insert(legacy)
          .select("id")
          .single());
      }
      if (insertError) {
        // Pure swap before RUN-19: price is still NOT NULL there. Say so
        // in plain words instead of leaking a column name.
        if (effectiveDeal === "swap" && /price/.test(insertError.message)) {
          throw new Error(
            "Swap ads need one small database update that hasn't been applied yet — please try again in a few minutes.",
          );
        }
        throw new Error(insertError.message);
      }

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

      // Wave 2 — profile phone (RUN-21): saved with the publish so the
      // "Show contact" reveal has something to show. Best effort — a
      // failure here never blocks the ad itself. Pre-RUN-21 the update
      // simply errors into the void (no phone column yet).
      const trimmedPhone = phone.trim();
      if (trimmedPhone !== (profilePhone ?? "")) {
        await supabase
          .from("profiles")
          .update({ phone: trimmedPhone || null })
          .eq("id", user.id);
      }

      // Wave 2 — the ad's spec values (RUN-22): straight after the
      // insert, while the owner-only RLS still sees us as the owner.
      // Best effort too — an ad without specs is still a good ad.
      if (inserted?.id && attrDefs && attrDefs.length > 0) {
        await saveListingValues(inserted.id, attrValues);
      }

      // Promo pick (step 4): with "⭐ Feature this ad" chosen, run its
      // checkout now that the listing exists. At ₦0 it grants instantly;
      // a priced feature hands off to the /pay hub (full navigation).
      // Either way the ad itself is already live, so we land on My ads.
      if (promo === "feature" && inserted?.id) {
        const promo = await startCheckout({
          purpose: "featured_ad",
          listingId: inserted.id,
          // Tier length when the prices loaded — the DB prices 7/14/30
          // from premium_settings (no days = the 30-day tier).
          ...(featuredTiers ? { days: promoDays } : {}),
          returnTo: "/my-ads",
        });
        if (promo.status === "checkout") {
          // The ad is live — wipe the form + draft before the redirect
          // so a back-button can never resurrect it mid-"Publishing…".
          finishPublish();
          return; // navigating to /pay now
        }
      }

      finishPublish();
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

  const locationPreview = city.trim() && state ? `${city.trim()}, ${state}` : state || city.trim();
  const previewImage = photos[0]?.preview ?? null;

  // City field: a dropdown of the state's seeded cities, with an "Other"
  // escape hatch — shown as free text when there's no list yet, the user
  // picked Other, or geolocation found a town that isn't in the seed.
  const cityOptions = state ? (citiesByState[state] ?? []) : [];
  const cityInList = city !== "" && cityOptions.includes(city);
  const showCityText = cityOptions.length === 0 || cityOther || (city !== "" && !cityInList);

  function summaryPrice(): string {
    const parsed = Number(price);
    const hasPrice =
      price.trim() !== "" && Number.isFinite(parsed) && parsed >= 0;
    if (effectiveDeal === "swap") {
      return hasPrice && parsed > 0 ? `Swap · +${formatPrice(parsed)}` : "Swap";
    }
    if (!hasPrice) return "—";
    // Free leads alone — "Free /year" reads like a price.
    const free = parsed === 0;
    return `${formatPrice(parsed)}${
      purpose === "rent" && !free ? " /year" : ""
    }`;
  }

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:py-10">
      <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
        Post an ad — free
      </h1>
      <p className="mt-1 text-sm text-zinc-600">
        Fill in the details. Every ad is reviewed before it goes live.
      </p>

      {/* Stepper */}
      <ol className="mt-6 flex items-center gap-1 sm:gap-2">
        {STEPS.map((s, i) => {
          const done = i < step;
          const active = i === step;
          return (
            <li key={s.label} className="flex flex-1 items-center gap-1 sm:gap-2">
              <button
                type="button"
                onClick={() => {
                  if (done) goToStep(i);
                }}
                disabled={!done}
                aria-current={active ? "step" : undefined}
                className={`flex items-center gap-2 ${done ? "cursor-pointer" : "cursor-default"}`}
              >
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold transition ${
                    active
                      ? "bg-emerald-600 text-white shadow-sm"
                      : done
                        ? "bg-emerald-100 text-emerald-700"
                        : "bg-zinc-200/80 text-zinc-500"
                  }`}
                >
                  {done ? "✓" : i + 1}
                </span>
                <span
                  className={`hidden text-xs font-semibold sm:inline sm:text-sm ${
                    active
                      ? "text-zinc-900"
                      : done
                        ? "text-emerald-700"
                        : "text-zinc-400"
                  }`}
                >
                  {s.label}
                </span>
              </button>
              {i < STEPS.length - 1 && (
                <span
                  className={`h-px flex-1 ${done ? "bg-emerald-300" : "bg-zinc-200"}`}
                />
              )}
            </li>
          );
        })}
      </ol>
      <p className="mt-2 text-xs font-medium text-zinc-500 sm:hidden">
        Step {step + 1} of {STEPS.length} — {STEPS[step].label}
      </p>

      {/* Live preview (desktop sidebar) */}
      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div>
          {error && (
            <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              {error}
            </div>
          )}
          {notice && (
            <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              {notice}
            </div>
          )}
          {resumed && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
              <span>
                📋 We restored your unfinished post — pick up where you left
                off.
              </span>
              <button
                type="button"
                onClick={startOver}
                className="btn btn-ghost shrink-0 py-1.5 text-xs"
              >
                Start over
              </button>
            </div>
          )}

          <PaymentReturn
            message="✅ Payment received — you can publish now."
            onReturn={() => {
              void refreshGate();
            }}
          />

          {/* C2/C4 — money gate (renders nothing while everything is free) */}
          {gate && gate.requires_payment && gate.fee_kobo > 0 && (
            <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              <p>
                💳 This category charges{" "}
                <strong>{koboToNaira(gate.fee_kobo)}</strong> per ad. Pay
                once, then publish.
              </p>
              <button
                type="button"
                disabled={gateBusy}
                onClick={() => void payFee()}
                className="btn btn-primary mt-2 px-4 py-2 text-xs disabled:opacity-50"
              >
                {gateBusy
                  ? "Working…"
                  : `Pay ${koboToNaira(gate.fee_kobo)}`}
              </button>
            </div>
          )}
          {gate && gate.requires_payment && gate.fee_kobo === 0 && (
            <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              <p>
                📦 You&apos;ve used all your free ads ({gate.used}/
                {gate.allowance}).
                {pack
                  ? ` A pack of ${pack.size} ads costs ${koboToNaira(pack.kobo)}.`
                  : ""}
              </p>
              <button
                type="button"
                disabled={gateBusy}
                onClick={() => void buyPack()}
                className="btn btn-primary mt-2 px-4 py-2 text-xs disabled:opacity-50"
              >
                {gateBusy
                  ? "Working…"
                  : `Buy a post pack${pack && pack.kobo > 0 ? ` — ${koboToNaira(pack.kobo)}` : " — Free"}`}
              </button>
            </div>
          )}
          {gate && !gate.requires_payment && gate.paid_fee_waiting && (
            <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
              ✅ Posting fee paid — publish when you&apos;re ready.
            </div>
          )}
          {gate &&
            !gate.requires_payment &&
            !gate.paid_fee_waiting &&
            (gate.allowance > 0 || gate.credits > 0) && (
              <div className="mb-4 rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-xs text-zinc-600">
                {gate.allowance > 0 && (
                  <>
                    Free ads:{" "}
                    <strong>
                      {gate.used}/{gate.allowance}
                    </strong>{" "}
                    used{gate.credits > 0 ? " · " : ""}
                  </>
                )}
                {gate.credits > 0 && (
                  <>
                    {gate.credits} pack credit
                    {gate.credits === 1 ? "" : "s"} available
                  </>
                )}
              </div>
            )}
          {/* Launch state (everything ₦0) — say "free" out loud instead
              of rendering nothing, and point at the promo choice. */}
          {gate &&
            !gate.requires_payment &&
            !gate.paid_fee_waiting &&
            gate.fee_kobo === 0 &&
            gate.allowance === 0 &&
            gate.credits === 0 && (
              <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
                ✅ <strong>Free to post</strong> — this ad costs nothing.
              </div>
            )}

          <form
            onSubmit={onSubmit}
            className="card p-5 sm:p-6"
            onKeyDown={(e) => {
              // Only real button clicks may act: Enter inside any field
              // (text, the promo radios, selects…) must never implicitly
              // submit the wizard — publishing takes a Publish click.
              if (e.key !== "Enter") return;
              const t = e.target;
              if (
                t instanceof HTMLTextAreaElement ||
                t instanceof HTMLButtonElement
              )
                return;
              e.preventDefault();
            }}
          >
            {/* Step 1 — Details */}
            {step === 0 && (
              <div className="flex flex-col gap-4">
                <div>
                  <h2 className="text-lg font-bold tracking-tight">Item details</h2>
                  <p className="mt-0.5 text-sm text-zinc-500">
                    What are you selling? Clear titles and honest descriptions
                    sell faster.
                  </p>
                </div>

                {/* 0026 — Sell | Swap (goods only; property is always a sale) */}
                {!isRealEstate && (
                  <div>
                    <p className="text-sm font-semibold text-zinc-800">
                      Deal type *
                    </p>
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

                <label className="text-sm font-semibold text-zinc-800">
                  Title *
                  <input
                    type="text"
                    required
                    maxLength={100}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. iPhone 13 — 128GB, excellent condition"
                    className="field field-lg mt-1.5 font-normal"
                  />
                </label>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="text-sm font-semibold text-zinc-800">
                    <label htmlFor="post-price" className="block">
                      {effectiveDeal === "swap" ? (
                        <>
                          Cash wanted (₦){" "}
                          <span className="font-normal text-zinc-500">
                            — optional
                          </span>
                        </>
                      ) : (
                        <>Price (₦) *</>
                      )}
                      <input
                        id="post-price"
                        type="number"
                        required={effectiveDeal === "sale"}
                        min={0}
                        step="1"
                        value={price}
                        onChange={(e) => setPrice(e.target.value)}
                        placeholder={
                          effectiveDeal === "swap"
                            ? "0 or empty = straight swap"
                            : "0 for free"
                        }
                        className="field field-lg mt-1.5 font-normal"
                      />
                    </label>
                    {/* Craigslist-style giveaway: one tap writes 0, the
                        ad then reads "Free" everywhere. Sale ads only —
                        a swap with no cash is already a straight swap. */}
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
                  <label className="text-sm font-semibold text-zinc-800">
                    Category *
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="field field-lg mt-1.5 font-normal"
                    >
                      {categories.map((c) => (
                        <option key={c.id} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {/* RUN-25 — subcategory under the category; only the
                    categories that have rows show it, and it's required
                    here (the edit form treats it as optional). */}
                {subcategories.length > 0 && (
                  <label className="text-sm font-semibold text-zinc-800">
                    Subcategory *
                    <select
                      value={subcategory}
                      onChange={(e) => setSubcategory(e.target.value)}
                      className="field field-lg mt-1.5 font-normal"
                    >
                      <option value="">Choose…</option>
                      {subcategories.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {/* RUN-31 — third level only when the chosen sub has
                    children (Kids → Boys/Girls…); required here too. */}
                {subSubcategories.length > 0 && (
                  <label className="text-sm font-semibold text-zinc-800">
                    Subcategory detail *
                    <select
                      value={subsubcategory}
                      onChange={(e) => setSubsubcategory(e.target.value)}
                      className="field field-lg mt-1.5 font-normal"
                    >
                      <option value="">Choose…</option>
                      {subSubcategories.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {/* RUN-24 — how firm the price is (Negotiable comes
                    preselected); swaps have no price to be firm about,
                    and neither does a free ad (nothing to negotiate). */}
                {effectiveDeal !== "swap" && Number(price) > 0 && (
                  <div>
                    <p className="text-sm font-semibold text-zinc-800">
                      Price type
                    </p>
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
                    <p className="text-sm font-semibold text-zinc-800">
                      Condition *
                    </p>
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
                  <div className="grid gap-4 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 sm:grid-cols-3">
                    <label className="text-sm font-semibold text-zinc-800">
                      Property type *
                      <select
                        value={propertyType}
                        onChange={(e) => setPropertyType(e.target.value)}
                        className="field field-lg mt-1.5 font-normal"
                      >
                        <option value="">Choose…</option>
                        {PROPERTY_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="text-sm font-semibold text-zinc-800">
                      Purpose *
                      <select
                        value={purpose}
                        onChange={(e) =>
                          setPurpose(e.target.value as "" | "sale" | "rent")
                        }
                        className="field field-lg mt-1.5 font-normal"
                      >
                        <option value="">Choose…</option>
                        <option value="sale">For Sale</option>
                        <option value="rent">For Rent / Lease</option>
                      </select>
                    </label>

                    {propertyType !== "Land" && (
                      <label className="text-sm font-semibold text-zinc-800">
                        Bedrooms *
                        <select
                          value={bedrooms}
                          onChange={(e) => setBedrooms(e.target.value)}
                          className="field field-lg mt-1.5 font-normal"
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

                {/* Wave 2 — the category's spec fields (RUN-22);
                    nothing renders before the admin defines any. */}
                {attrDefs && attrDefs.length > 0 && (
                  <div className="grid gap-4 rounded-2xl border border-sky-200 bg-sky-50/50 p-4 sm:grid-cols-2">
                    <p className="text-xs font-bold uppercase tracking-wide text-sky-700 sm:col-span-2">
                      📋 Specifications
                    </p>
                    {attrDefs.map((a) => {
                      // RUN-33 — Model stays locked until Make is picked,
                      // then lists only that make's models.
                      const view = specFieldView(a, attrValues, attrDefs);
                      return (
                        <label
                          key={a.id}
                          className="text-sm font-semibold text-zinc-800"
                        >
                          {a.name}
                          {a.required ? " *" : ""}
                          {a.kind === "select" ? (
                            <select
                              value={attrValues[a.id] ?? ""}
                              disabled={view.locked}
                              onChange={(e) =>
                                setAttrValues((v) =>
                                  applyAttributeValue(
                                    attrDefs,
                                    a,
                                    e.target.value,
                                    v,
                                  ),
                                )
                              }
                              className="field field-lg mt-1.5 font-normal"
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
                              inputMode={
                                a.kind === "number" ? "decimal" : undefined
                              }
                              value={attrValues[a.id] ?? ""}
                              onChange={(e) =>
                                setAttrValues((v) =>
                                  applyAttributeValue(
                                    attrDefs,
                                    a,
                                    e.target.value,
                                    v,
                                  ),
                                )
                              }
                              placeholder={
                                a.kind === "number" ? "e.g. 5000" : ""
                              }
                              className="field field-lg mt-1.5 font-normal"
                            />
                          )}
                        </label>
                      );
                    })}
                  </div>
                )}

                <label className="text-sm font-semibold text-zinc-800">
                  Description *
                  <textarea
                    rows={5}
                    required
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Describe your item: condition, reason for selling, anything a buyer should know…"
                    className="field field-lg mt-1.5 font-normal"
                  />
                </label>

                {/* Wave 2 — optional contact phone (RUN-21): buyers
                    reveal it behind "Show contact" and call back; leave
                    empty to stay chat-only. */}
                <label className="text-sm font-semibold text-zinc-800">
                  Contact phone (optional)
                  <input
                    type="tel"
                    inputMode="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="0801 234 5678"
                    className="field field-lg mt-1.5 font-normal"
                  />
                  <span className="mt-1 text-xs font-normal text-zinc-500">
                    Buyers see it behind a &quot;Show contact&quot; button on
                    your ad — leave empty to stay chat-only.
                  </span>
                </label>
              </div>
            )}

            {/* Step 2 — Photos */}
            {step === 1 && (
              <div className="flex flex-col gap-4">
                <div>
                  <h2 className="text-lg font-bold tracking-tight">Add photos</h2>
                  <p className="mt-0.5 text-sm text-zinc-500">
                    Upload at least {MIN_PHOTOS} photos, up to {MAX_PHOTOS}.
                    The first photo is your cover — tap ⭐ Make cover on any
                    photo to change it.
                  </p>
                </div>

                <div className="rounded-2xl border border-dashed border-zinc-300 bg-zinc-50/70 p-5 text-center">
                  <p className="text-3xl" aria-hidden>
                    📷
                  </p>
                  <p className="mt-2 text-sm font-medium text-zinc-800">
                    {photos.length} of {MAX_PHOTOS} photos added
                  </p>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    disabled={photos.length >= MAX_PHOTOS}
                    onChange={onPhotosChange}
                    className="mt-3 block w-full cursor-pointer text-sm text-zinc-600 file:mr-3 file:rounded-full file:border-0 file:bg-emerald-50 file:px-4 file:py-2 file:text-sm file:font-semibold file:text-emerald-800 hover:file:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-50"
                  />
                  <p className="mt-2 text-xs leading-relaxed text-zinc-500">
                    First photo = cover. Every photo gets a centred{" "}
                    <strong>Posted on Tonlists</strong> mark with your name,
                    and any picture uploaded before — by you or anyone else —
                    is rejected. Max {MAX_PHOTO_MB}MB each, JPG or PNG.
                  </p>
                </div>

                {photos.length > 0 && (
                  <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4">
                    {photos.map((photo, i) => (
                      <li key={i} className="relative">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={photo.preview}
                          alt={`Photo ${i + 1}`}
                          className="aspect-square w-full rounded-xl border border-zinc-200 object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => removePhoto(i)}
                          aria-label={`Remove photo ${i + 1}`}
                          className="absolute -right-2 -top-2 flex h-7 w-7 items-center justify-center rounded-full bg-zinc-800 text-xs text-white shadow hover:bg-red-600"
                        >
                          ✕
                        </button>
                        {i === 0 ? (
                          <span className="absolute bottom-1.5 left-1.5 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white shadow">
                            Cover
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => makeCover(i)}
                            aria-label={`Make photo ${i + 1} the cover`}
                            className="absolute bottom-1.5 left-1.5 rounded-full bg-zinc-900/75 px-2 py-0.5 text-[10px] font-semibold text-white shadow backdrop-blur hover:bg-zinc-900"
                          >
                            ⭐ Make cover
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {/* Step 3 — Location */}
            {step === 2 && (
              <div className="flex flex-col gap-4">
                <div>
                  <h2 className="text-lg font-bold tracking-tight">Where is it?</h2>
                  <p className="mt-0.5 text-sm text-zinc-500">
                    Buyers search by state and city, so pick the closest match.
                  </p>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="text-sm font-semibold text-zinc-800">
                    State *
                    <select
                      required
                      value={state}
                      onChange={(e) => {
                        stateTouched.current = true;
                        const next = e.target.value;
                        setState(next);
                        // A city picked in the old state doesn't apply here.
                        if (city && !cityOther && !(citiesByState[next] ?? []).includes(city)) {
                          setCity("");
                        }
                      }}
                      className="field field-lg mt-1.5 font-normal"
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
                  <label className="text-sm font-semibold text-zinc-800">
                    City / Town *
                    {showCityText ? (
                      <input
                        type="text"
                        required
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        maxLength={60}
                        placeholder="e.g. Ikeja"
                        className="field field-lg mt-1.5 font-normal"
                      />
                    ) : (
                      <select
                        required
                        value={cityInList ? city : ""}
                        onChange={(e) => {
                          if (e.target.value === "__other__") {
                            setCityOther(true);
                            setCity("");
                          } else {
                            setCityOther(false);
                            setCity(e.target.value);
                          }
                        }}
                        className="field field-lg mt-1.5 font-normal"
                      >
                        <option value="">Choose city…</option>
                        {cityOptions.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                        <option value="__other__">Other (type it in)…</option>
                      </select>
                    )}
                    {showCityText && cityOptions.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setCityOther(false);
                          setCity("");
                        }}
                        className="mt-1 block text-xs font-normal text-emerald-700 hover:underline"
                      >
                        ← Choose from the list instead
                      </button>
                    )}
                  </label>
                </div>

                <p className="rounded-2xl border border-emerald-100 bg-emerald-50/60 p-3 text-xs leading-relaxed text-emerald-900">
                  🔒 Your exact address is never shown publicly — buyers only
                  see your city and state, and you arrange the meeting place
                  with them in chat.
                </p>
              </div>
            )}

            {/* Step 4 — Review */}
            {step === 3 && (
              <div className="flex flex-col gap-4">
                <div>
                  <h2 className="text-lg font-bold tracking-tight">Review &amp; publish</h2>
                  <p className="mt-0.5 text-sm text-zinc-500">
                    Check everything looks right. You can edit any section
                    before publishing.
                  </p>
                </div>

                <dl className="divide-y divide-zinc-100 rounded-2xl border border-zinc-200">
                  <div className="flex items-start justify-between gap-3 p-3.5">
                    <div className="min-w-0">
                      <dt className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
                        Title
                      </dt>
                      <dd className="mt-0.5 break-words text-sm font-medium text-zinc-900">
                        {title.trim() || "—"}
                      </dd>
                    </div>
                    <button
                      type="button"
                      onClick={() => goToStep(0)}
                      className="shrink-0 text-xs font-semibold text-emerald-700 hover:underline"
                    >
                      Edit
                    </button>
                  </div>
                  <div className="flex items-start justify-between gap-3 p-3.5">
                    <div className="min-w-0">
                      <dt className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
                        Price
                      </dt>
                      <dd className="mt-0.5 text-sm font-semibold text-emerald-700">
                        {summaryPrice()}
                        {effectiveDeal !== "swap" && (
                          <span className="ml-1.5 font-normal text-zinc-500">
                            {priceType === "fixed"
                              ? "🔒 Fixed price"
                              : "💬 Negotiable"}
                          </span>
                        )}
                      </dd>
                    </div>
                    <button
                      type="button"
                      onClick={() => goToStep(0)}
                      className="shrink-0 text-xs font-semibold text-emerald-700 hover:underline"
                    >
                      Edit
                    </button>
                  </div>
                  <div className="flex items-start justify-between gap-3 p-3.5">
                    <div className="min-w-0">
                      <dt className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
                        Category &amp; details
                      </dt>
                      <dd className="mt-0.5 text-sm text-zinc-900">
                        {category}
                        {subcategory ? ` › ${subcategory}` : ""}
                        {subsubcategory ? ` › ${subsubcategory}` : ""}
                        {needsCondition && condition
                          ? ` · ${conditionLabel(condition)}`
                          : ""}
                        {isRealEstate
                          ? [
                              propertyType,
                              purpose === "sale"
                                ? "For Sale"
                                : purpose === "rent"
                                  ? "For Rent"
                                  : "",
                              needsBedrooms && bedrooms
                                ? bedrooms === "0"
                                  ? "Self-contain"
                                  : `${bedrooms} bedroom${Number(bedrooms) > 1 ? "s" : ""}`
                                : "",
                            ]
                              .filter(Boolean)
                              .map((s) => ` · ${s}`)
                              .join("")
                          : ""}
                      </dd>
                    </div>
                    <button
                      type="button"
                      onClick={() => goToStep(0)}
                      className="shrink-0 text-xs font-semibold text-emerald-700 hover:underline"
                    >
                      Edit
                    </button>
                  </div>
                  <div className="flex items-start justify-between gap-3 p-3.5">
                    <div className="min-w-0">
                      <dt className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
                        Photos
                      </dt>
                      <dd className="mt-1 flex flex-wrap gap-1.5">
                        {photos.map((photo, i) => (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            key={i}
                            src={photo.preview}
                            alt=""
                            className="h-12 w-12 rounded-lg border border-zinc-200 object-cover"
                          />
                        ))}
                        <span className="self-center text-xs text-zinc-500">
                          {photos.length} photo{photos.length === 1 ? "" : "s"}
                        </span>
                      </dd>
                    </div>
                    <button
                      type="button"
                      onClick={() => goToStep(1)}
                      className="shrink-0 text-xs font-semibold text-emerald-700 hover:underline"
                    >
                      Edit
                    </button>
                  </div>
                  <div className="flex items-start justify-between gap-3 p-3.5">
                    <div className="min-w-0">
                      <dt className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
                        Location
                      </dt>
                      <dd className="mt-0.5 text-sm text-zinc-900">
                        {locationPreview || "—"}
                      </dd>
                    </div>
                    <button
                      type="button"
                      onClick={() => goToStep(2)}
                      className="shrink-0 text-xs font-semibold text-emerald-700 hover:underline"
                    >
                      Edit
                    </button>
                  </div>
                </dl>

                <div className="rounded-2xl border border-zinc-200 bg-zinc-50 p-3.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
                    Description
                  </p>
                  <p className="mt-1 line-clamp-4 whitespace-pre-wrap text-sm text-zinc-700">
                    {description.trim() || "—"}
                  </p>
                </div>

                {/* Mobile live preview on the review step */}
                <div className="lg:hidden">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                    Live preview
                  </p>
                  <PreviewCard
                    title={title}
                    price={price}
                    condition={needsCondition ? condition : ""}
                    dealType={effectiveDeal}
                    purpose={isRealEstate ? purpose : ""}
                    image={previewImage}
                    location={locationPreview}
                  />
                </div>

                <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                  ⏳ Every ad is reviewed by our team before it appears
                  publicly. You&apos;ll find it under{" "}
                  <strong>My ads</strong> while it waits.
                </p>

                {/* Last-stage pick — free OR promo (either/or). Picking
                    free never locks out the promo: the ⭐ Feature button
                    stays on My ads and on the listing page. */}
                <div className="rounded-2xl border border-zinc-200 p-3.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
                    How do you want to publish?
                  </p>
                  <div className="mt-2 flex flex-col gap-2">
                    <label
                      className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${
                        promo === "free"
                          ? "border-brand bg-brand-soft"
                          : "border-zinc-200 bg-white hover:border-brand"
                      }`}
                    >
                      <input
                        type="radio"
                        name="promo-choice"
                        checked={promo === "free"}
                        onChange={() => setPromo("free")}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-brand"
                      />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-zinc-900">
                          Post for free
                        </span>
                        <span className="mt-0.5 block text-xs text-zinc-500">
                          Your ad goes live at no cost. You can still ⭐
                          Feature it later from My ads.
                        </span>
                      </span>
                    </label>
                    <label
                      className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${
                        promo === "feature"
                          ? "border-brand bg-brand-soft"
                          : "border-zinc-200 bg-white hover:border-brand"
                      }`}
                    >
                      <input
                        type="radio"
                        name="promo-choice"
                        checked={promo === "feature"}
                        onChange={() => setPromo("feature")}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-brand"
                      />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-zinc-900">
                          ⭐ Feature this ad
                          {featureKobo !== null && (
                            <>
                              {" "}
                              —{" "}
                              {featureKobo > 0
                                ? `${koboToNaira(featureKobo)} for ${featureDays} days`
                                : "free"}
                            </>
                          )}
                        </span>
                        <span className="mt-0.5 block text-xs text-zinc-500">
                          {featureKobo && featureKobo > 0
                            ? `Shows it at the top of every list for ${featureDays} days — you pay on the next page, after publishing.`
                            : `Shows it at the top of every list with a Featured badge for ${featureDays} days.`}
                        </span>
                        {/* Duration picker — 7/14/30 straight from
                            premium_settings, lowest first and pre-selected
                            (Tony, 29 Dec). Picking a tier also selects the
                            feature option. */}
                        {featuredTiers && (
                          <select
                            value={promoDays}
                            onChange={(e) => {
                              setPromoDays(Number(e.target.value));
                              setPromo("feature");
                            }}
                            aria-label="Feature length"
                            className="field mt-2 block w-full text-xs"
                          >
                            {featuredTiers.map((t) => (
                              <option key={t.days} value={t.days}>
                                Feature for {t.days} days —{" "}
                                {t.kobo > 0 ? koboToNaira(t.kobo) : "Free"}
                              </option>
                            ))}
                          </select>
                        )}
                      </span>
                    </label>
                  </div>
                </div>
              </div>
            )}

            {/* Navigation */}
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-zinc-100 pt-5">
              {step > 0 ? (
                <button
                  type="button"
                  onClick={goBack}
                  disabled={busy}
                  className="btn btn-ghost py-2.5"
                >
                  ← Back
                </button>
              ) : (
                <span />
              )}

              {step < STEPS.length - 1 ? (
                <button
                  type="button"
                  onClick={goNext}
                  disabled={busy}
                  className="btn btn-primary px-6 disabled:opacity-60"
                >
                  Continue →
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={busy || promo === null}
                  className="btn btn-primary px-6 disabled:opacity-60"
                >
                  {busy
                    ? "Publishing…"
                    : promo === null
                      ? "Choose how to publish"
                      : promo === "feature"
                        ? `Publish ad & ⭐ Feature — ${
                            featureKobo && featureKobo > 0
                              ? koboToNaira(featureKobo)
                              : "free"
                          }`
                        : gate && gate.fee_kobo > 0
                          ? "Publish ad"
                          : "Publish ad — free"}
                </button>
              )}
            </div>
          </form>
        </div>

        {/* Desktop live preview */}
        <aside className="hidden lg:block">
          <div className="sticky top-20">
            <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
              Live preview
            </p>
            <div className="mt-2">
              <PreviewCard
                title={title}
                price={price}
                condition={needsCondition ? condition : ""}
                dealType={effectiveDeal}
                purpose={isRealEstate ? purpose : ""}
                image={previewImage}
                location={locationPreview}
              />
            </div>
            <p className="mt-2 text-xs leading-relaxed text-zinc-500">
              This is how buyers will see your ad in search results. It updates
              as you type.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
