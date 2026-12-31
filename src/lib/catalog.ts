import { supabase } from "@/lib/supabase";
import { CATEGORIES, NIGERIAN_STATES, NO_CONDITION_CATEGORIES } from "@/lib/constants";

// Catalog = categories + locations, now stored in the database
// (migration 0012_catalog.sql) and managed from /admin/catalog.
// The public site reads them through the loaders below; if the tables
// are missing (migration not run yet) everything falls back to the
// original hardcoded lists, so the site never breaks.

export type CatalogCategory = {
  id: string;
  name: string;
  kind: "general" | "property";
  no_condition: boolean;
  sort_order: number;
  active: boolean;
};

export type CatalogRegion = {
  id: string;
  country_id: string;
  name: string;
  sort_order: number;
  active: boolean;
};

export type CatalogCountry = {
  id: string;
  name: string;
  currency: string;
  sort_order: number;
  active: boolean;
};

export type CatalogCity = {
  name: string;
  state: string; // parent region name (e.g. "Ikeja" -> "Lagos")
};

/** The site's original hardcoded lists — used until 0012 runs. */
export const FALLBACK_CATEGORIES: CatalogCategory[] = CATEGORIES.map(
  (name, i) => ({
    id: `fallback-${i}`,
    name,
    kind: name === "Real Estate" ? "property" : "general",
    no_condition: (NO_CONDITION_CATEGORIES as readonly string[]).includes(name),
    sort_order: i + 1,
    active: true,
  }),
);

export const FALLBACK_STATES: string[] = [...NIGERIAN_STATES];

/** RUN-25 — subcategories of one category, seeded by SQL only (no admin
 *  UI yet). Returns [] when the table doesn't exist yet or the category
 *  has none, so callers simply hide their dropdown/pills.
 *  RUN-31 — pass the parent subcategory name to get its CHILDREN
 *  (level 3); with no parent argument you get the level-2 rows only.
 *  Pre-RUN-31 the `parent` column is missing: the level-2 call retries
 *  unfiltered (identical rows back then) and the level-3 call reports
 *  "no children". */
export async function fetchSubcategories(
  category: string,
  parent?: string,
): Promise<string[]> {
  const run = () => {
    const base = supabase
      .from("subcategories")
      .select("name")
      .eq("category", category)
      .eq("active", true);
    const scoped =
      parent === undefined ? base.is("parent", null) : base.eq("parent", parent);
    return scoped.order("sort_order").order("name");
  };
  let { data, error } = await run();
  if (error && /parent/.test(error.message)) {
    if (parent !== undefined) return []; // RUN-31 not applied → no children
    // RUN-31 not applied → every row is level 2, so unfiltered is exact.
    ({ data, error } = await supabase
      .from("subcategories")
      .select("name")
      .eq("category", category)
      .eq("active", true)
      .order("sort_order")
      .order("name"));
  }
  if (error) return [];
  return (data ?? []).map((r) => r.name);
}

/** "Property" form fields follow the category's kind, not its name,
 *  so renaming "Real Estate" in admin keeps its special form. */
export function isPropertyCategory(
  categories: CatalogCategory[],
  name: string,
): boolean {
  const found = categories.find((c) => c.name === name);
  return found ? found.kind === "property" : name === "Real Estate";
}

/** Hide the New/Used question for jobs, services and property ads. */
export function categoryNeedsCondition(
  categories: CatalogCategory[],
  name: string,
): boolean {
  const found = categories.find((c) => c.name === name);
  return found ? !found.no_condition : !(NO_CONDITION_CATEGORIES as readonly string[]).includes(name);
}

/**
 * Server-side loader for public pages (home, browse). RLS already
 * restricts anon to active rows; errors (table missing) fall back to
 * the original hardcoded lists.
 */
export async function loadPublicCatalog(): Promise<{
  categories: CatalogCategory[];
  states: string[];
  cities: CatalogCity[];
}> {
  const [cats, regs, cities] = await Promise.all([
    supabase.from("categories").select("*").order("sort_order").order("name"),
    supabase.from("regions").select("*").order("sort_order").order("name"),
    // Embedded parent name keeps this one round-trip; RLS already limits
    // anon to active rows (a missing cities table just yields []).
    supabase.from("cities").select("name, active, regions(name)").order("name"),
  ]);

  return {
    categories: cats.error
      ? FALLBACK_CATEGORIES
      : (cats.data ?? []).filter((c) => c.active),
    states: regs.error
      ? FALLBACK_STATES
      : (regs.data ?? []).filter((r) => r.active).map((r) => r.name),
    cities: cities.error
      ? []
      : (cities.data ?? [])
          .filter((c) => c.active && regionName(c.regions))
          .map((c) => ({ name: c.name, state: regionName(c.regions)! })),
  };
}

/** The cities embed types `regions` as either shape without generated DB types. */
function regionName(regions: unknown): string | undefined {
  if (Array.isArray(regions)) return (regions[0]?.name as string) ?? undefined;
  return (regions as { name?: string } | null)?.name;
}
