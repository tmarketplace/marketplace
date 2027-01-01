// The specs system (Wave 2, RUN-22): admin-managed fields per
// category, what each ad says about them, and the helpers the post
// form, edit form, ad page and admin UI all share. Every read is
// error-guarded — pre-RUN-22 the tables don't exist and callers just
// get null / an empty list, so the site degrades to "no specs".
import { supabase } from "@/lib/supabase";

export type AttributeKind = "text" | "number" | "select";

export type CategoryAttribute = {
  id: string;
  category: string;
  name: string;
  kind: AttributeKind;
  options: string[] | null;
  required: boolean;
  position: number;
  active: boolean;
  /** RUN-33 — parent field name for a dependent select (null = standalone). */
  depends_on?: string | null;
  /** RUN-33 — dependent choices keyed by the parent's picked value. */
  options_map?: Record<string, string[]> | null;
};

/**
 * RUN-33 — what one spec field should render: its options, and for a
 * dependent field (Model → Make) whether it's locked until the parent
 * has a value. Pre-RUN-33 rows simply lack the columns and come back
 * as standalone fields — behaviour unchanged.
 */
export type SpecFieldView = {
  options: string[];
  locked: boolean;
  parentName: string | null;
};

export function specFieldView(
  attr: CategoryAttribute,
  values: Record<string, string>,
  defs: CategoryAttribute[],
): SpecFieldView {
  if (!attr.depends_on) {
    return { options: attr.options ?? [], locked: false, parentName: null };
  }
  const parent = defs.find((d) => d.name === attr.depends_on);
  const parentValue = parent ? (values[parent.id] ?? "") : "";
  return {
    options: parentValue ? attr.options_map?.[parentValue] ?? [] : [],
    locked: parentValue === "",
    parentName: attr.depends_on,
  };
}

/**
 * RUN-33 — the shared onChange for every spec field: stores the new
 * value, then drops each dependent field's value when the new choice
 * no longer allows it (changing Make can't keep a Honda model under a
 * Toyota). `fallback` lets a caller read values it hasn't copied into
 * `current` yet (the edit form's saved values) — a cleared child is
 * written into the result as "" so it overrides the stale fallback.
 * Returns the next attrValues map.
 */
export function applyAttributeValue(
  defs: CategoryAttribute[],
  changed: CategoryAttribute,
  value: string,
  current: Record<string, string>,
  fallback: Record<string, string> = {},
): Record<string, string> {
  const next = { ...current, [changed.id]: value };
  for (const d of defs) {
    if (d.depends_on !== changed.name) continue;
    const allowed = d.options_map?.[value] ?? [];
    const held = next[d.id] ?? fallback[d.id] ?? "";
    if (held && !allowed.includes(held)) next[d.id] = "";
  }
  return next;
}

/** One rendered spec line: "Battery" -> "5000 mAh". */
export type SpecRow = { label: string; value: string };

/** Active fields for a category in display order (null = no RUN-22). */
export async function fetchCategoryAttributes(
  category: string,
): Promise<CategoryAttribute[] | null> {
  if (!category) return [];
  const { data, error } = await supabase
    .from("category_attributes")
    .select("*")
    .eq("category", category)
    .eq("active", true)
    .order("position")
    .order("name");
  if (error) return null;
  return (data ?? []) as CategoryAttribute[];
}

/** attribute id -> value for one ad (null = no RUN-22). */
export async function fetchListingValues(
  listingId: string,
): Promise<Record<string, string> | null> {
  const { data, error } = await supabase
    .from("listing_attribute_values")
    .select("attribute_id, value")
    .eq("listing_id", listingId);
  if (error) return null;
  const out: Record<string, string> = {};
  for (const row of data ?? []) out[row.attribute_id] = row.value;
  return out;
}

/**
 * Replace an ad's spec values wholesale (post: straight after the
 * insert; edit: delete + insert). Blank values are dropped — an empty
 * field means "not said", not an empty row. RLS only lets the ad's
 * owner write, so a stale session simply no-ops.
 */
export async function saveListingValues(
  listingId: string,
  values: Record<string, string>,
): Promise<void> {
  const rows = Object.entries(values)
    .map(([attribute_id, value]) => ({
      listing_id: listingId,
      attribute_id,
      value: value.trim(),
    }))
    .filter((r) => r.value !== "");
  await supabase
    .from("listing_attribute_values")
    .delete()
    .eq("listing_id", listingId);
  if (rows.length > 0) {
    await supabase.from("listing_attribute_values").insert(rows);
  }
}
