import { isPropertyCategory, categoryNeedsCondition, type CatalogCategory } from "@/lib/catalog";
import { nairaToKobo } from "@/lib/payments";

export const CSV_HEADERS = [
  "title",
  "price",
  "category",
  "subcategory",
  "condition",
  "price_type",
  "state",
  "city",
  "description",
  "image_urls",
] as const;

export type BulkRow = {
  title: string;
  description: string;
  price: number; // kobo
  category: string;
  location: string;
  image_paths: string[] | null;
  condition: "brand_new" | "foreign_used" | "locally_used" | null;
  price_type: "negotiable" | "fixed";
  subcategory: string | null;
};

export type RowError = { row: number; field: string; msg: string };
export type RowWarning = { row: number; field: string; msg: string };

export type NormalizedRow = {
  row: number;
  valid: BulkRow | null;
  errors: RowError[];
  warnings: RowWarning[];
  // display helpers
  displayPrice: string;
  displayCity: string;
  imageCount: number;
};

const CONDITION_ALIASES: Record<string, BulkRow["condition"]> = {
  brand_new: "brand_new",
  "brand new": "brand_new",
  new: "brand_new",
  "factory new": "brand_new",
  foreign_used: "foreign_used",
  "foreign used": "foreign_used",
  tokunbo: "foreign_used",
  "tokunbo used": "foreign_used",
  locally_used: "locally_used",
  "locally used": "locally_used",
  used: "locally_used",
  "nigerian used": "locally_used",
};

function stripBom(s: string): string {
  return s.charCodeAt(0) === 0xfeff ? s.slice(1) : s;
}

/** RFC 4180-ish CSV parser (quotes, "" escapes, CRLF/LF, BOM). */
export function parseCsv(text: string): string[][] {
  const s = stripBom(text).replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inQuotes) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      // skip a trailing empty line
      const isLast = i === s.length - 1;
      const isEmptyRow = row.length === 1 && row[0].trim() === "";
      if (!isEmptyRow || !isLast) {
        if (!(isEmptyRow && rows.length === 0)) rows.push(row);
      }
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  // last field/row (if file didn't end with newline)
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    const isEmptyRow = row.length === 1 && row[0].trim() === "";
    if (!isEmptyRow) rows.push(row);
  }
  // drop a single trailing empty row
  if (rows.length > 0) {
    const last = rows[rows.length - 1];
    if (last.every((c) => c.trim() === "")) rows.pop();
  }
  return rows;
}

export function rowsToObjects(text: string): {
  headers: string[];
  records: Record<string, string>[];
  rowNumbers: number[]; // 1-based data row number (excluding header)
} {
  const rows = parseCsv(text);
  if (rows.length === 0) return { headers: [], records: [], rowNumbers: [] };
  const headers = rows[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
  const records: Record<string, string>[] = [];
  const rowNumbers: number[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (r.every((c) => c.trim() === "")) continue; // skip blank lines
    const obj: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]] = (r[c] ?? "").trim();
    }
    records.push(obj);
    rowNumbers.push(i); // 1 = header, so first data row is 2 in file terms? keep as data-row index
  }
  return { headers, records, rowNumbers };
}

export function sampleCsv(): string {
  const header = CSV_HEADERS.join(",");
  const rows = [
    [
      "iPhone 13 Pro 256GB",
      "650000",
      "Mobile Phones",
      "iPhone",
      "foreign_used",
      "negotiable",
      "Lagos",
      "Ikeja",
      "Clean iPhone 13 Pro, 256GB, battery health 90%. Comes with box.",
      "https://example.com/iphone-front.jpg|https://example.com/iphone-back.jpg",
    ],
    [
      "HP EliteBook 840 G6",
      "420000",
      "Electronics",
      "Laptops",
      "locally_used",
      "fixed",
      "Lagos",
      "Lekki",
      "Core i5, 16GB RAM, 256GB SSD. Good working condition.",
      "https://example.com/laptop.jpg",
    ],
  ];
  const esc = (v: string) => {
    if (/[",\n]/.test(v)) return `"${v.replace(/"/g, '""')}"`;
    return v;
  };
  return [header, ...rows.map((r) => r.map(esc).join(","))].join("\n") + "\n";
}

export function downloadSampleCsv(): void {
  const blob = new Blob([sampleCsv()], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "tonlists-bulk-upload-template.csv";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function splitImageUrls(raw: string): { urls: string[]; dropped: number } {
  if (!raw.trim()) return { urls: [], dropped: 0 };
  const parts = raw
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean);
  const urls: string[] = [];
  let dropped = 0;
  for (const p of parts) {
    if (/^https?:\/\//i.test(p)) {
      if (!urls.includes(p)) urls.push(p);
    } else {
      dropped++;
    }
  }
  const capped = urls.slice(0, 12);
  return { urls: capped, dropped: dropped + Math.max(0, urls.length - 12) };
}

export function normalizeCondition(
  raw: string,
  needsCondition: boolean,
): { value: BulkRow["condition"]; error?: string } {
  const key = raw.trim().toLowerCase();
  if (!key) {
    if (needsCondition) return { value: null, error: "Condition is required for this category." };
    return { value: null };
  }
  const mapped = CONDITION_ALIASES[key] ?? null;
  if (!mapped) {
    return {
      value: null,
      error: "Use brand_new, foreign_used, or locally_used.",
    };
  }
  if (!needsCondition) return { value: null }; // Jobs/Services/etc ignore condition
  return { value: mapped };
}

export function normalizePriceType(raw: string): "negotiable" | "fixed" {
  const v = raw.trim().toLowerCase();
  if (/^fix/.test(v)) return "fixed";
  return "negotiable";
}

/** Match a raw state name to a canonical one (mirrors post/page.tsx). */
export function matchState(raw: string, states: string[]): string | undefined {
  const r = raw.toLowerCase().replace(/\s+state$/, "").trim();
  if (!r) return undefined;
  if (r.includes("federal capital") || r.includes("fct") || r === "abuja") {
    return states.includes("FCT (Abuja)") ? "FCT (Abuja)" : undefined;
  }
  return states.find((s) => {
    const t = s.toLowerCase().replace(/\s*\(.*\)$/, "");
    return t === r || r.includes(t) || t.includes(r);
  });
}

export type CatalogForCsv = {
  categories: CatalogCategory[];
  states: string[];
  cities: { name: string; state: string }[];
};

export function validateRows(
  records: Record<string, string>[],
  rowNumbers: number[],
  catalog: CatalogForCsv,
  subcatsByCategory: Record<string, string[] | null>,
): NormalizedRow[] {
  return records.map((rec, i) => {
    const row = rowNumbers[i] ?? i + 2;
    const errors: RowError[] = [];
    const warnings: RowWarning[] = [];

    const title = (rec.title ?? "").trim();
    if (title.length < 3) errors.push({ row, field: "title", msg: "Title must be at least 3 characters." });

    const priceRaw = (rec.price ?? "").trim();
    const priceKobo = priceRaw ? nairaToKobo(priceRaw) : 0;
    if (!priceRaw || !Number.isFinite(priceKobo) || priceKobo <= 0) {
      errors.push({ row, field: "price", msg: "Price must be a positive number (e.g. 150000 or ₦150,000)." });
    }

    const catRaw = (rec.category ?? "").trim();
    const catMatch = catalog.categories.find(
      (c) => c.name.toLowerCase() === catRaw.toLowerCase(),
    );
    if (!catRaw) {
      errors.push({ row, field: "category", msg: "Category is required." });
    } else if (!catMatch) {
      errors.push({ row, field: "category", msg: `Unknown category "${catRaw}". Use an existing category name.` });
    }

    const category = catMatch?.name ?? catRaw;

    if (catMatch && isPropertyCategory(catalog.categories, category)) {
      errors.push({
        row,
        field: "category",
        msg: "Real Estate rows need the property form — post those individually.",
      });
    }

    const needsCondition = catMatch ? categoryNeedsCondition(catalog.categories, category) : true;
    const condRes = normalizeCondition(rec.condition ?? "", needsCondition);
    if (condRes.error) errors.push({ row, field: "condition", msg: condRes.error });

    const priceType = normalizePriceType(rec.price_type ?? "");

    const stateRaw = (rec.state ?? "").trim();
    const cityRaw = (rec.city ?? "").trim();
    const canonicalState = matchState(stateRaw, catalog.states);
    if (!stateRaw) {
      errors.push({ row, field: "state", msg: "State is required." });
    } else if (!canonicalState) {
      errors.push({ row, field: "state", msg: `Unknown state "${stateRaw}".` });
    }
    if (!cityRaw) {
      errors.push({ row, field: "city", msg: "City is required." });
    }

    const location = canonicalState && cityRaw ? `${cityRaw}, ${canonicalState}` : "";

    // Subcategory: validate only when we have a known list for this category.
    const subRaw = (rec.subcategory ?? "").trim();
    let subcategory: string | null = null;
    if (subRaw) {
      const known = subcatsByCategory[category];
      if (known && known.length > 0) {
        const found = known.find((s) => s.toLowerCase() === subRaw.toLowerCase());
        if (found) subcategory = found;
        else {
          errors.push({
            row,
            field: "subcategory",
            msg: `Unknown subcategory "${subRaw}" for ${category}.`,
          });
        }
      } else {
        // No known list (no subcategories for this category, or lookup unavailable) — accept as-is.
        subcategory = subRaw;
      }
    }

    const { urls, dropped } = splitImageUrls(rec.image_urls ?? "");
    if (dropped > 0) {
      warnings.push({ row, field: "image_urls", msg: `${dropped} image URL(s) were ignored (must be http/https).` });
    }
    if (urls.length === 0 && (rec.image_urls ?? "").trim()) {
      warnings.push({ row, field: "image_urls", msg: "No valid http(s) image URLs found." });
    }

    const description = (rec.description ?? "").trim().slice(0, 10000);

    const valid: BulkRow | null =
      errors.length === 0
        ? {
            title,
            description,
            price: Math.round(priceKobo),
            category,
            location,
            image_paths: urls.length > 0 ? urls : null,
            condition: condRes.value,
            price_type: priceType,
            subcategory,
          }
        : null;

    return {
      row,
      valid,
      errors,
      warnings,
      displayPrice: priceRaw,
      displayCity: cityRaw || "—",
      imageCount: urls.length,
    };
  });
}
