export type Listing = {
  id: string;
  user_id: string;
  title: string;
  description: string;
  /** null = pure swap, no cash wanted (0026 — absent-not-null only for swaps). */
  price: number | null;
  category: string;
  location: string | null;
  image_path: string | null;
  image_paths?: string[] | null;
  condition?: "brand_new" | "foreign_used" | "locally_used" | null;
  property_type?: string | null;
  purpose?: "sale" | "rent" | null;
  bedrooms?: number | null;
  /** 0026 — "sale" by default; absent until RUN-19 has run. */
  deal_type?: "sale" | "swap" | null;
  status: string;
  created_at: string;
  featured_until?: string | null;
  top_until?: string | null;
  /** RUN-24 — 'negotiable' (the default) | 'fixed'; absent pre-RUN-24. */
  price_type?: "negotiable" | "fixed" | null;
  /** RUN-25 — browse subcategory ("Smartphones"); null = listed under All. */
  subcategory?: string | null;
  /** 0021 — absent until RUN-14 has run ("not tracked yet"). */
  views_count?: number | null;
  clicks_count?: number | null;
  /**
   * Card feeds attach this (src/lib/sellers.ts) for the Jiji-style
   * trust line — "✓ Verified · 5 yrs on Tonlists". Absent = hidden.
   */
  seller?: {
    full_name?: string | null;
    verified?: boolean | null;
    created_at?: string | null;
    /** RUN-24 — the owner's store account → "Tonlists Direct" badge. */
    is_official_store?: boolean | null;
  } | null;
};

/** The three conditions sellers pick (0026) — post form, filters, badges. */
export const CONDITIONS = [
  { value: "brand_new", label: "Brand New", hint: "Unused, still in the box" },
  {
    value: "foreign_used",
    label: "Foreign Used",
    hint: "Used abroad — UK used, US used",
  },
  {
    value: "locally_used",
    label: "Locally Used",
    hint: "Used here in Nigeria",
  },
] as const;

export type ConditionValue = (typeof CONDITIONS)[number]["value"];

/** RUN-24 — how firm the price is; Negotiable is the Nigerian default and
 *  comes preselected on both forms. The ad page shows it as a pill beside
 *  the price (swaps never show one — there's no price to be firm about). */
export const PRICE_TYPES = [
  {
    value: "negotiable",
    label: "💬 Negotiable",
    hint: "Room to bargain — buyers will chat",
  },
  {
    value: "fixed",
    label: "🔒 Fixed price",
    hint: "The price is final, no offers",
  },
] as const;

export type PriceTypeValue = (typeof PRICE_TYPES)[number]["value"];

/** Display label for a stored condition value (null → null). */
export function conditionLabel(value?: string | null): string | null {
  return CONDITIONS.find((c) => c.value === normalizeCondition(value))?.label ?? null;
}

/**
 * Legacy pre-RUN-19 rows still carry "new"/"used" — map them to the
 * values RUN-19 relabels them to, so badges and metadata stay correct
 * in the minutes between deploy and the SQL being applied.
 */
export function normalizeCondition(
  value?: string | null,
): ConditionValue | null {
  if (value === "new") return "brand_new";
  if (value === "used") return "locally_used";
  return (value as ConditionValue | null) ?? null;
}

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

/** Raw money formatting — never says "Free". For filters and guides,
 *  where a number is a bound, not an asking price. */
export function formatNaira(price: number): string {
  // TODO(later): detect visitor country and pick currency automatically
  // (e.g.₦ for Nigeria, £ for UK). For now: Naira.
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 0,
  }).format(price);
}

/** Asking price for an ad: ₦0 means the item is FREE (Craigslist-style,
 *  valid in every section), null means a swap with no cash asked. */
export function formatPrice(price: number | null | undefined): string {
  // null = a pure swap asked for no cash (0026) — nothing to format.
  if (price == null) return "—";
  // A zero price is not "no money", it's "free" — say so out loud.
  if (price === 0) return "Free";
  return formatNaira(price);
}

/** Compact price line for an ad: "₦750,000", "Swap", "Swap · +₦5,000". */
export function priceLabel(listing: {
  price?: number | null;
  deal_type?: string | null;
}): string {
  if (listing.deal_type === "swap") {
    return listing.price != null && listing.price > 0
      ? `Swap · +${formatPrice(listing.price)}`
      : "Swap";
  }
  return formatPrice(listing.price);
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

/**
 * Card trust line (Jiji's "5+ years on Jiji"): full years on the
 * platform, or the join month for accounts under a year old — every
 * Tonlists account is new at launch, so the month form is the common
 * one. Null when there's no date to judge by.
 */
export function memberTenure(createdAt?: string | null): string | null {
  if (!createdAt) return null;
  const t = new Date(createdAt).getTime();
  if (Number.isNaN(t)) return null;
  const years = (Date.now() - t) / (365.25 * 86400000);
  if (years >= 1) {
    const n = Math.floor(years);
    return `${n} yr${n > 1 ? "s" : ""} on Tonlists`;
  }
  return `Joined ${new Date(t).toLocaleDateString("en-GB", {
    month: "short",
    year: "numeric",
  })}`;
}

/**
 * Shared price-guide math (Wave 2) — the /listings guide bar and an
 * ad page's market-price line both use it. null until there's a real
 * spread: one ad isn't a market.
 */
export function computePriceStats(values: number[]): {
  min: number;
  max: number;
  median: number;
  count: number;
} | null {
  // Free ads (price 0) are excluded: a giveaway must not drag the
  // guide's floor to "Free". Only real asking prices make a market.
  const prices = values
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b);
  if (prices.length < 2) return null;
  const min = prices[0];
  const max = prices[prices.length - 1];
  const mid = Math.floor(prices.length / 2);
  const median =
    prices.length % 2 ? prices[mid] : Math.round((prices[mid - 1] + prices[mid]) / 2);
  return { min, max, median, count: prices.length };
}

// ---------------------------------------------------------------------------
// Market price for this MODEL (Tony, 29 Dec) — ad pages must never mix
// "iPhone 5s" money with "iPhone 13 Pro Max" money the way a category-wide
// range does. Two ads count as the same model when, after stripping noise
// words (marketing, colour, storage), the SMALLER token set fits inside the
// bigger one and the extras aren't trim words (Pro/Max/Slim/…).
// ---------------------------------------------------------------------------

/** Words that carry no model information in a title. */
const MODEL_STOPWORDS = new Set([
  // marketing / grade
  "unlocked", "sealed", "new", "original", "official", "genuine", "for",
  "sale", "sell", "selling", "cheap", "best", "price", "naira", "negotiable",
  "urgent", "available", "quality", "brand", "grade", "condition",
  // country / provenance
  "uk", "usa", "foreign", "locally", "used",
  // fillers
  "the", "a", "an", "of", "in", "on", "at", "to", "my", "your", "one",
  "number", "with", "and", "or", "is", "it", "this", "that",
  // colours
  "black", "white", "blue", "red", "green", "gold", "silver", "grey", "gray",
  "pink", "purple", "yellow", "orange", "navy", "cream", "beige", "brown",
  "starlight", "midnight", "sky",
]);

/** Storage sizes are spec, not model ("128GB", "1TB"). */
const STORAGE_RE = /^\d+(\.\d+)?(gb|tb|mb)$/;

/** Trim levels mean a DIFFERENT product at a different price. */
const TRIM_WORDS = new Set([
  "pro", "max", "plus", "ultra", "mini", "se", "lite", "prime", "turbo",
  "edition", "fe", "air", "slim", "fold", "flip", "promax",
]);

/** Extras like "5G" are the same model; "13" or "v600am" are not. */
const BENIGN_EXTRA_DIGITS = /^(2|3|4|5)g$/;

/** Accessories name the model too but never set its market price. */
const ACCESSORY_RE =
  /\b(case|cover|charger|charging|cable|adapter|protector|tempered|glass|skin|pouch|holder|stand|replacement|parts|part|battery|screen|film)\b/;

/** Split a title into model-bearing tokens (noise already dropped). */
function titleTokens(title: string): { digits: string[]; words: string[] } {
  const raw = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const digits: string[] = [];
  const words: string[] = [];
  for (const t of raw) {
    if (MODEL_STOPWORDS.has(t)) continue;
    if (STORAGE_RE.test(t)) continue;
    if (/\d/.test(t)) digits.push(t);
    else words.push(t);
  }
  return { digits, words };
}

/** true when every token of `small` sits inside `big` (extras must not
 *  change the product — no trim words, no unknown model codes). */
function fitsInside(
  small: { digits: string[]; words: string[] },
  big: { digits: string[]; words: string[] },
): boolean {
  if (!small.words.every((w) => big.words.includes(w))) return false;
  if (!small.digits.every((d) => big.digits.includes(d))) return false;
  const extraWords = big.words.filter((w) => !small.words.includes(w));
  if (extraWords.some((w) => TRIM_WORDS.has(w))) return false;
  const extraDigits = big.digits.filter((d) => !small.digits.includes(d));
  return extraDigits.every((d) => BENIGN_EXTRA_DIGITS.test(d));
}

/** Do two ad titles describe the same model? */
export function sameModel(a: string, b: string): boolean {
  const aLow = a.toLowerCase();
  const bLow = b.toLowerCase();
  // An accessory (case, battery, stand…) is priced by itself, never by
  // the model it names — and neither is a title with nothing to match.
  if (ACCESSORY_RE.test(aLow) || ACCESSORY_RE.test(bLow)) return false;
  const A = titleTokens(a);
  const B = titleTokens(b);
  if (A.digits.length + A.words.length === 0) return false;
  if (B.digits.length + B.words.length === 0) return false;

  if (A.digits.length > 0 || B.digits.length > 0) {
    // At least one side names a model number — the other must repeat it.
    return fitsInside(A, B) || fitsInside(B, A);
  }
  // No numbers anywhere (rare): fall back to a strong word overlap.
  const shared = A.words.filter((w) => B.words.includes(w));
  const shortest = Math.min(A.words.length, B.words.length);
  return shared.length >= 2 && shared.length >= Math.ceil(shortest * 0.6);
}

/**
 * Market price for the CURRENT ad's model (Tony, 29 Dec): only same-model,
 * nationwide sale ads count, and the line stays hidden below 3 matches —
 * "few ads" is not a market. Swap ads never get here (no cash to quote).
 */
export function computeModelPriceStats(
  currentTitle: string,
  rows: { title?: string | null; price: number }[],
): {
  min: number;
  max: number;
  median: number;
  count: number;
} | null {
  const prices = rows
    .filter((r) => sameModel(currentTitle, r.title ?? ""))
    .map((r) => Number(r.price));
  if (prices.length < 3) return null;
  return computePriceStats(prices);
}
