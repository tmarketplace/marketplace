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
};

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
