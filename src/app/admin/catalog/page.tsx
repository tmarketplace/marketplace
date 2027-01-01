"use client";

// Categories & locations: manage the database lists that drive every
// dropdown, chip and filter on the public site (0012_catalog.sql).
// Writes go through admin_* RPCs (settings.manage) and are audit-logged;
// renames cascade to existing ads inside those RPCs.
import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/AdminShell";
import {
  DangerButton,
  GhostButton,
  NoPermissionCard,
  NoticeBar,
  PageHeader,
  SetupCard,
} from "@/components/admin/bits";
import { can, isMissingFn } from "@/lib/admin";
import { supabase } from "@/lib/supabase";
import type { AttributeKind, CategoryAttribute } from "@/lib/attributes";

type CategoryRow = {
  id: string;
  name: string;
  kind: "general" | "property";
  no_condition: boolean;
  sort_order: number;
  active: boolean;
};

type CountryRow = {
  id: string;
  name: string;
  currency: string;
  sort_order: number;
  active: boolean;
};

type RegionRow = {
  id: string;
  country_id: string;
  name: string;
  sort_order: number;
  active: boolean;
};

type CityRow = {
  id: string;
  region_id: string;
  name: string;
  sort_order: number;
  active: boolean;
};

const inputCls =
  "rounded-lg border border-zinc-300 px-2 py-1.5 text-sm outline-none focus:border-brand bg-white";
const labelCls = "flex flex-col gap-1 text-[11px] font-medium text-zinc-500";
const cardCls = "rounded-xl border border-zinc-200 bg-white p-4 shadow-sm";
const thCls = "px-2 py-1 text-left text-[11px] font-semibold uppercase tracking-wide text-zinc-400";

export default function AdminCatalogPage() {
  const { me } = useAdmin();

  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [countries, setCountries] = useState<CountryRow[]>([]);
  const [regions, setRegions] = useState<RegionRow[]>([]);
  const [cities, setCities] = useState<CityRow[]>([]);

  const [setup, setSetup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // "Add" forms
  const [newCat, setNewCat] = useState({
    name: "",
    kind: "general" as "general" | "property",
    no_condition: false,
  });
  const [newCountry, setNewCountry] = useState({ name: "", currency: "NGN" });
  const [newRegion, setNewRegion] = useState({ name: "", country_id: "" });
  const [newCity, setNewCity] = useState({ name: "", region_id: "" });
  // Only show this state's cities (207 rows is too many to scroll at once).
  const [cityFilter, setCityFilter] = useState("");

  // Wave 2 — the specs system (RUN-22): fields per category. Loaded
  // separately from the lists above so a missing table (RUN-22 not run
  // yet) degrades to a local SetupCard instead of breaking the page.
  const [attributes, setAttributes] = useState<CategoryAttribute[]>([]);
  const [attrMissing, setAttrMissing] = useState(false);
  const [attrFilter, setAttrFilter] = useState("");
  const [newAttr, setNewAttr] = useState({
    category: "",
    name: "",
    kind: "text" as AttributeKind,
    options: "",
    required: false,
    position: 0,
  });

  const load = useCallback(async () => {
    const [cats, cos, regs, cityRes] = await Promise.all([
      supabase.from("categories").select("*").order("sort_order").order("name"),
      supabase.from("countries").select("*").order("sort_order").order("name"),
      supabase.from("regions").select("*").order("sort_order").order("name"),
      supabase.from("cities").select("*").order("name"),
    ]);
    const firstErr = cats.error ?? cos.error ?? regs.error;
    if (isMissingFn(firstErr)) {
      setSetup(true);
      return;
    }
    if (firstErr) {
      setError(firstErr.message);
      return;
    }
    setCategories((cats.data ?? []) as CategoryRow[]);
    setCountries((cos.data ?? []) as CountryRow[]);
    const regionList = (regs.data ?? []) as RegionRow[];
    setRegions(regionList);
    setNewRegion((r) =>
      r.country_id ? r : { ...r, country_id: regionList[0]?.country_id ?? "" },
    );
    // A missing cities table (0014 not run yet) just shows no rows.
    if (!cityRes.error) {
      const cityList = (cityRes.data ?? []) as CityRow[];
      setCities(cityList);
      setNewCity((c) =>
        c.region_id ? c : { ...c, region_id: regionList[0]?.id ?? "" },
      );
    }

    // Wave 2 — spec fields (RUN-22): a missing table degrades to the
    // "run this file" card inside the section, not a page error.
    const attrRes = await supabase
      .from("category_attributes")
      .select("*")
      .order("category")
      .order("position")
      .order("name");
    if (attrRes.error) {
      setAttrMissing(true);
    } else {
      setAttrMissing(false);
      const attrList = (attrRes.data ?? []) as CategoryAttribute[];
      setAttributes(attrList);
      const firstCat = ((cats.data ?? []) as CategoryRow[])[0]?.name ?? "";
      setNewAttr((a) => (a.category ? a : { ...a, category: firstCat }));
    }
  }, []);

  useEffect(() => {
    if (!can(me, "settings.manage")) return;
    (async () => {
      await load();
    })();
  }, [me, load]);

  /** Shared RPC wrapper: run an admin_* write, then reload the lists. */
  async function call(
    rpc: string,
    args: Record<string, unknown>,
    okMsg: string,
  ): Promise<boolean> {
    setBusy(true);
    setNotice(null);
    setError(null);
    const { error: err } = await supabase.rpc(rpc, args);
    setBusy(false);
    if (err) {
      setError(err.message);
      return false;
    }
    setNotice(okMsg);
    await load();
    return true;
  }

  function updCat(id: string, patch: Partial<CategoryRow>) {
    setCategories((rows) =>
      rows.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    );
  }
  function updCountry(id: string, patch: Partial<CountryRow>) {
    setCountries((rows) =>
      rows.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    );
  }
  function updRegion(id: string, patch: Partial<RegionRow>) {
    setRegions((rows) =>
      rows.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    );
  }
  function updCity(id: string, patch: Partial<CityRow>) {
    setCities((rows) => rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }
  function updAttr(id: string, patch: Partial<CategoryAttribute>) {
    setAttributes((rows) =>
      rows.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    );
  }

  if (!can(me, "settings.manage")) {
    return (
      <div>
        <PageHeader title="Categories & locations" />
        <NoPermissionCard what="category & location settings" />
      </div>
    );
  }

  return (
    <div>
      <PageHeader title="Categories & locations">
        <button
          onClick={load}
          className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:border-brand"
        >
          ↻ Refresh
        </button>
      </PageHeader>
      <p className="mt-1 text-sm text-zinc-500">
        These lists power every dropdown, chip and filter on the public site.
        Renaming an item updates existing ads automatically; deactivating hides
        it from the public while staff still see it here.
      </p>

      <NoticeBar text={notice} />
      {error && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {setup && <SetupCard file="RUN-THIS-IN-SUPABASE-5.sql" />}

      {/* ===================== CATEGORIES ===================== */}
      <section className={`${cardCls} mt-6`}>
        <h2 className="text-sm font-semibold">Categories</h2>

        {/* Add category */}
        <div className="mt-3 flex flex-wrap items-end gap-3 border-b border-zinc-100 pb-3">
          <label className={labelCls}>
            Name
            <input
              value={newCat.name}
              onChange={(e) => setNewCat({ ...newCat, name: e.target.value })}
              placeholder="e.g. Sports & Hobbies"
              className={`${inputCls} w-52`}
            />
          </label>
          <label className={labelCls}>
            Form type
            <select
              value={newCat.kind}
              onChange={(e) =>
                setNewCat({ ...newCat, kind: e.target.value as "general" | "property" })
              }
              className={`${inputCls} w-40`}
            >
              <option value="general">Normal ad</option>
              <option value="property">Property form</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm text-zinc-600">
            <input
              type="checkbox"
              checked={newCat.no_condition}
              onChange={(e) =>
                setNewCat({ ...newCat, no_condition: e.target.checked })
              }
            />
            Hide New/Used
          </label>
          <GhostButton
            busy={busy}
            onClick={() =>
              call(
                "admin_save_category",
                {
                  p_id: null,
                  p_name: newCat.name,
                  p_kind: newCat.kind,
                  p_no_condition: newCat.no_condition,
                  p_sort_order: categories.length + 1,
                  p_active: true,
                },
                "Category added.",
              ).then((ok) => {
                if (ok) setNewCat({ name: "", kind: "general", no_condition: false });
              })
            }
          >
            Add category
          </GhostButton>
        </div>

        {categories.length === 0 && !setup && (
          <p className="mt-3 text-sm text-zinc-500">No categories.</p>
        )}

        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr>
                <th className={thCls}>Name</th>
                <th className={thCls}>Form</th>
                <th className={thCls}>No cond.</th>
                <th className={thCls}>Order</th>
                <th className={thCls}>Live</th>
                <th className={thCls}></th>
              </tr>
            </thead>
            <tbody>
              {categories.map((c) => (
                <tr key={c.id} className="border-t border-zinc-100">
                  <td className="px-2 py-1.5">
                    <input
                      value={c.name}
                      onChange={(e) => updCat(c.id, { name: e.target.value })}
                      className={inputCls}
                    />
                  </td>
                  <td className="px-2 py-1.5">
                    <select
                      value={c.kind}
                      onChange={(e) =>
                        updCat(c.id, {
                          kind: e.target.value as "general" | "property",
                        })
                      }
                      className={inputCls}
                    >
                      <option value="general">Normal</option>
                      <option value="property">Property</option>
                    </select>
                  </td>
                  <td className="px-2 py-1.5 text-center">
                    <input
                      type="checkbox"
                      checked={c.no_condition}
                      onChange={(e) =>
                        updCat(c.id, { no_condition: e.target.checked })
                      }
                    />
                  </td>
                  <td className="px-2 py-1.5">
                    <input
                      type="number"
                      value={c.sort_order}
                      onChange={(e) =>
                        updCat(c.id, { sort_order: Number(e.target.value) })
                      }
                      className={`${inputCls} w-16`}
                    />
                  </td>
                  <td className="px-2 py-1.5 text-center">
                    <input
                      type="checkbox"
                      checked={c.active}
                      onChange={(e) => updCat(c.id, { active: e.target.checked })}
                    />
                  </td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-right">
                    <GhostButton
                      busy={busy}
                      onClick={() =>
                        call(
                          "admin_save_category",
                          {
                            p_id: c.id,
                            p_name: c.name,
                            p_kind: c.kind,
                            p_no_condition: c.no_condition,
                            p_sort_order: c.sort_order,
                            p_active: c.active,
                          },
                          "Category saved — ads using the old name were updated.",
                        )
                      }
                    >
                      Save
                    </GhostButton>{" "}
                    <DangerButton
                      busy={busy}
                      onClick={() => {
                        if (
                          !confirm(
                            `Delete "${c.name}"? (Only possible if no ads use it — you can deactivate instead.)`,
                          )
                        )
                          return;
                        call(
                          "admin_delete_category",
                          { p_id: c.id },
                          "Category deleted.",
                        );
                      }}
                    >
                      Delete
                    </DangerButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* ===================== SPEC FIELDS (Wave 2) ===================== */}
      <section className={`${cardCls} mt-6`}>
        <h2 className="text-sm font-semibold">
          Specifications — the fields sellers fill per category
        </h2>
        <p className="mt-1 text-xs text-zinc-500">
          e.g. Phones → Battery / Storage. Sellers see them on the post &amp;
          edit forms; buyers see them as a table on every ad (and Google sees
          them too).
        </p>

        {attrMissing ? (
          <div className="mt-3">
            <SetupCard file="RUN-THIS-IN-SUPABASE-22.sql" />
          </div>
        ) : (
          <>
            {/* Add field */}
            <div className="mt-3 flex flex-wrap items-end gap-3 border-b border-zinc-100 pb-3">
              <label className={labelCls}>
                Category
                <select
                  value={newAttr.category}
                  onChange={(e) =>
                    setNewAttr({ ...newAttr, category: e.target.value })
                  }
                  className={`${inputCls} w-44`}
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className={labelCls}>
                Field name
                <input
                  value={newAttr.name}
                  onChange={(e) =>
                    setNewAttr({ ...newAttr, name: e.target.value })
                  }
                  placeholder="e.g. Battery"
                  className={`${inputCls} w-44`}
                />
              </label>
              <label className={labelCls}>
                Type
                <select
                  value={newAttr.kind}
                  onChange={(e) =>
                    setNewAttr({ ...newAttr, kind: e.target.value as AttributeKind })
                  }
                  className={`${inputCls} w-32`}
                >
                  <option value="text">Text</option>
                  <option value="number">Number</option>
                  <option value="select">List</option>
                </select>
              </label>
              {newAttr.kind === "select" && (
                <label className={labelCls}>
                  Options (comma separated)
                  <input
                    value={newAttr.options}
                    onChange={(e) =>
                      setNewAttr({ ...newAttr, options: e.target.value })
                    }
                    placeholder="Good, Fair, Poor"
                    className={`${inputCls} w-52`}
                  />
                </label>
              )}
              <label className="flex items-center gap-2 text-sm text-zinc-600">
                <input
                  type="checkbox"
                  checked={newAttr.required}
                  onChange={(e) =>
                    setNewAttr({ ...newAttr, required: e.target.checked })
                  }
                />
                Required
              </label>
              <GhostButton
                busy={busy}
                onClick={() =>
                  call(
                    "admin_save_attribute",
                    {
                      p_id: null,
                      p_category: newAttr.category,
                      p_name: newAttr.name,
                      p_kind: newAttr.kind,
                      p_options:
                        newAttr.kind === "select"
                          ? newAttr.options
                              .split(",")
                              .map((s) => s.trim())
                              .filter(Boolean)
                          : [],
                      p_required: newAttr.required,
                      p_position: newAttr.position,
                      p_active: true,
                    },
                    "Field added.",
                  ).then((ok) => {
                    if (ok)
                      setNewAttr((a) => ({
                        ...a,
                        name: "",
                        options: "",
                        required: false,
                      }));
                  })
                }
              >
                Add field
              </GhostButton>
            </div>

            {attributes.length === 0 && (
              <p className="mt-3 text-sm text-zinc-500">
                No fields yet — add one and the Specifications table appears on
                every ad in that category.
              </p>
            )}

            <div className="mt-3 flex flex-wrap items-end gap-3">
              <label className={labelCls}>
                Show only
                <select
                  value={attrFilter}
                  onChange={(e) => setAttrFilter(e.target.value)}
                  className={`${inputCls} w-44`}
                >
                  <option value="">All categories</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead>
                  <tr>
                    <th className={thCls}>Category</th>
                    <th className={thCls}>Name</th>
                    <th className={thCls}>Type</th>
                    <th className={thCls}>Options</th>
                    <th className={thCls}>Req.</th>
                    <th className={thCls}>Order</th>
                    <th className={thCls}>Live</th>
                    <th className={thCls}></th>
                  </tr>
                </thead>
                <tbody>
                  {attributes
                    .filter((a) => !attrFilter || a.category === attrFilter)
                    .map((a) => (
                      <tr key={a.id} className="border-t border-zinc-100">
                        <td className="px-2 py-1.5">
                          <select
                            value={a.category}
                            onChange={(e) =>
                              updAttr(a.id, { category: e.target.value })
                            }
                            className={inputCls}
                          >
                            {!categories.some((c) => c.name === a.category) && (
                              <option value={a.category}>{a.category}</option>
                            )}
                            {categories.map((c) => (
                              <option key={c.id} value={c.name}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-2 py-1.5">
                          <input
                            value={a.name}
                            onChange={(e) =>
                              updAttr(a.id, { name: e.target.value })
                            }
                            className={inputCls}
                          />
                        </td>
                        <td className="px-2 py-1.5">
                          <select
                            value={a.kind}
                            onChange={(e) =>
                              updAttr(a.id, {
                                kind: e.target.value as AttributeKind,
                              })
                            }
                            className={inputCls}
                          >
                            <option value="text">Text</option>
                            <option value="number">Number</option>
                            <option value="select">List</option>
                          </select>
                        </td>
                        <td className="px-2 py-1.5">
                          <input
                            value={(a.options ?? []).join(", ")}
                            onChange={(e) =>
                              updAttr(a.id, {
                                options: e.target.value
                                  .split(",")
                                  .map((s) => s.trim())
                                  .filter(Boolean),
                              })
                            }
                            placeholder={a.kind === "select" ? "a, b, c" : ""}
                            disabled={a.kind !== "select" || !!a.depends_on}
                            className={`${inputCls} w-40 disabled:bg-zinc-50`}
                          />
                          {a.depends_on && (
                            <p className="mt-0.5 max-w-44 text-[10px] leading-tight text-amber-700">
                              Keyed per {a.depends_on} in SQL (RUN-33) — the
                              choices entered here do not apply
                            </p>
                          )}
                        </td>
                        <td className="px-2 py-1.5 text-center">
                          <input
                            type="checkbox"
                            checked={a.required}
                            onChange={(e) =>
                              updAttr(a.id, { required: e.target.checked })
                            }
                          />
                        </td>
                        <td className="px-2 py-1.5">
                          <input
                            type="number"
                            value={a.position}
                            onChange={(e) =>
                              updAttr(a.id, {
                                position: Number(e.target.value),
                              })
                            }
                            className={`${inputCls} w-16`}
                          />
                        </td>
                        <td className="px-2 py-1.5 text-center">
                          <input
                            type="checkbox"
                            checked={a.active}
                            onChange={(e) =>
                              updAttr(a.id, { active: e.target.checked })
                            }
                          />
                        </td>
                        <td className="whitespace-nowrap px-2 py-1.5 text-right">
                          <GhostButton
                            busy={busy}
                            onClick={() =>
                              call(
                                "admin_save_attribute",
                                {
                                  p_id: a.id,
                                  p_category: a.category,
                                  p_name: a.name,
                                  p_kind: a.kind,
                                  p_options:
                                    a.kind === "select" ? (a.options ?? []) : [],
                                  p_required: a.required,
                                  p_position: a.position,
                                  p_active: a.active,
                                },
                                "Field saved.",
                              )
                            }
                          >
                            Save
                          </GhostButton>{" "}
                          <DangerButton
                            busy={busy}
                            onClick={() => {
                              if (
                                !confirm(
                                  `Delete "${a.name}"? Values saved on ads are removed too.`,
                                )
                              )
                                return;
                              call(
                                "admin_delete_attribute",
                                { p_id: a.id },
                                "Field deleted.",
                              );
                            }}
                          >
                            Delete
                          </DangerButton>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* ===================== COUNTRIES ===================== */}
      <section className={`${cardCls} mt-6`}>
        <h2 className="text-sm font-semibold">Countries</h2>

        <div className="mt-3 flex flex-wrap items-end gap-3 border-b border-zinc-100 pb-3">
          <label className={labelCls}>
            Name
            <input
              value={newCountry.name}
              onChange={(e) =>
                setNewCountry({ ...newCountry, name: e.target.value })
              }
              placeholder="e.g. Ghana"
              className={`${inputCls} w-44`}
            />
          </label>
          <label className={labelCls}>
            Currency
            <input
              value={newCountry.currency}
              onChange={(e) =>
                setNewCountry({
                  ...newCountry,
                  currency: e.target.value.toUpperCase().slice(0, 3),
                })
              }
              placeholder="NGN"
              className={`${inputCls} w-24`}
            />
          </label>
          <GhostButton
            busy={busy}
            onClick={() =>
              call(
                "admin_save_country",
                {
                  p_id: null,
                  p_name: newCountry.name,
                  p_currency: newCountry.currency,
                  p_sort_order: countries.length + 1,
                  p_active: true,
                },
                "Country added.",
              ).then((ok) => {
                if (ok) setNewCountry({ name: "", currency: "NGN" });
              })
            }
          >
            Add country
          </GhostButton>
        </div>

        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr>
                <th className={thCls}>Name</th>
                <th className={thCls}>Currency</th>
                <th className={thCls}>Order</th>
                <th className={thCls}>Live</th>
                <th className={thCls}></th>
              </tr>
            </thead>
            <tbody>
              {countries.map((c) => (
                <tr key={c.id} className="border-t border-zinc-100">
                  <td className="px-2 py-1.5">
                    <input
                      value={c.name}
                      onChange={(e) => updCountry(c.id, { name: e.target.value })}
                      className={inputCls}
                    />
                  </td>
                  <td className="px-2 py-1.5">
                    <input
                      value={c.currency}
                      onChange={(e) =>
                        updCountry(c.id, {
                          currency: e.target.value.toUpperCase().slice(0, 3),
                        })
                      }
                      className={`${inputCls} w-20`}
                    />
                  </td>
                  <td className="px-2 py-1.5">
                    <input
                      type="number"
                      value={c.sort_order}
                      onChange={(e) =>
                        updCountry(c.id, { sort_order: Number(e.target.value) })
                      }
                      className={`${inputCls} w-16`}
                    />
                  </td>
                  <td className="px-2 py-1.5 text-center">
                    <input
                      type="checkbox"
                      checked={c.active}
                      onChange={(e) =>
                        updCountry(c.id, { active: e.target.checked })
                      }
                    />
                  </td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-right">
                    <GhostButton
                      busy={busy}
                      onClick={() =>
                        call(
                          "admin_save_country",
                          {
                            p_id: c.id,
                            p_name: c.name,
                            p_currency: c.currency,
                            p_sort_order: c.sort_order,
                            p_active: c.active,
                          },
                          "Country saved.",
                        )
                      }
                    >
                      Save
                    </GhostButton>{" "}
                    <DangerButton
                      busy={busy}
                      onClick={() => {
                        if (!confirm(`Delete "${c.name}"? Its regions must be removed first.`))
                          return;
                        call(
                          "admin_delete_country",
                          { p_id: c.id },
                          "Country deleted.",
                        );
                      }}
                    >
                      Delete
                    </DangerButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* ===================== REGIONS ===================== */}
      <section className={`${cardCls} mt-6`}>
        <h2 className="text-sm font-semibold">
          Regions (states) — shown in every location dropdown
        </h2>

        <div className="mt-3 flex flex-wrap items-end gap-3 border-b border-zinc-100 pb-3">
          <label className={labelCls}>
            Name
            <input
              value={newRegion.name}
              onChange={(e) => setNewRegion({ ...newRegion, name: e.target.value })}
              placeholder="e.g. Enugu"
              className={`${inputCls} w-44`}
            />
          </label>
          <label className={labelCls}>
            Country
            <select
              value={newRegion.country_id}
              onChange={(e) =>
                setNewRegion({ ...newRegion, country_id: e.target.value })
              }
              className={`${inputCls} w-40`}
            >
              {countries.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <GhostButton
            busy={busy}
            onClick={() =>
              call(
                "admin_save_region",
                {
                  p_id: null,
                  p_country_id: newRegion.country_id,
                  p_name: newRegion.name,
                  p_sort_order: regions.length + 1,
                  p_active: true,
                },
                "Region added.",
              ).then((ok) => {
                if (ok) setNewRegion((r) => ({ ...r, name: "" }));
              })
            }
          >
            Add region
          </GhostButton>
        </div>

        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr>
                <th className={thCls}>Name</th>
                <th className={thCls}>Country</th>
                <th className={thCls}>Order</th>
                <th className={thCls}>Live</th>
                <th className={thCls}></th>
              </tr>
            </thead>
            <tbody>
              {regions.map((r) => (
                <tr key={r.id} className="border-t border-zinc-100">
                  <td className="px-2 py-1.5">
                    <input
                      value={r.name}
                      onChange={(e) => updRegion(r.id, { name: e.target.value })}
                      className={inputCls}
                    />
                  </td>
                  <td className="px-2 py-1.5">
                    <select
                      value={r.country_id}
                      onChange={(e) =>
                        updRegion(r.id, { country_id: e.target.value })
                      }
                      className={inputCls}
                    >
                      {countries.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-2 py-1.5">
                    <input
                      type="number"
                      value={r.sort_order}
                      onChange={(e) =>
                        updRegion(r.id, { sort_order: Number(e.target.value) })
                      }
                      className={`${inputCls} w-16`}
                    />
                  </td>
                  <td className="px-2 py-1.5 text-center">
                    <input
                      type="checkbox"
                      checked={r.active}
                      onChange={(e) => updRegion(r.id, { active: e.target.checked })}
                    />
                  </td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-right">
                    <GhostButton
                      busy={busy}
                      onClick={() =>
                        call(
                          "admin_save_region",
                          {
                            p_id: r.id,
                            p_country_id: r.country_id,
                            p_name: r.name,
                            p_sort_order: r.sort_order,
                            p_active: r.active,
                          },
                          "Region saved — ads using the old name were updated.",
                        )
                      }
                    >
                      Save
                    </GhostButton>{" "}
                    <DangerButton
                      busy={busy}
                      onClick={() => {
                        if (
                          !confirm(
                            `Delete "${r.name}"? (Only possible if no ads use it — you can deactivate instead.)`,
                          )
                        )
                          return;
                        call("admin_delete_region", { p_id: r.id }, "Region deleted.");
                      }}
                    >
                      Delete
                    </DangerButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* ===================== CITIES ===================== */}
      <section className={`${cardCls} mt-6`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">
            Cities — what sellers pick after the state
          </h2>
          <label className="flex items-center gap-2 text-[11px] font-medium text-zinc-500">
            Show state
            <select
              value={cityFilter}
              onChange={(e) => setCityFilter(e.target.value)}
              className={`${inputCls} w-44`}
            >
              <option value="">All states ({cities.length})</option>
              {regions.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({cities.filter((c) => c.region_id === r.id).length})
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="mt-3 flex flex-wrap items-end gap-3 border-b border-zinc-100 pb-3">
          <label className={labelCls}>
            Name
            <input
              value={newCity.name}
              onChange={(e) => setNewCity({ ...newCity, name: e.target.value })}
              placeholder="e.g. Ikeja"
              className={`${inputCls} w-44`}
            />
          </label>
          <label className={labelCls}>
            State
            <select
              value={newCity.region_id}
              onChange={(e) =>
                setNewCity({ ...newCity, region_id: e.target.value })
              }
              className={`${inputCls} w-44`}
            >
              {regions.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
          <GhostButton
            busy={busy}
            onClick={() =>
              call(
                "admin_save_city",
                {
                  p_id: null,
                  p_region_id: newCity.region_id,
                  p_name: newCity.name,
                  p_sort_order: 0,
                  p_active: true,
                },
                "City added.",
              ).then((ok) => {
                if (ok) {
                  setNewCity((c) => ({ ...c, name: "" }));
                  // Jump to the state we just added into, so it's visible.
                  setCityFilter((f) => f || newCity.region_id);
                }
              })
            }
          >
            Add city
          </GhostButton>
        </div>

        {cities.length === 0 && (
          <p className="mt-3 text-sm text-zinc-500">
            No cities yet — run RUN-THIS-IN-SUPABASE-7.sql (migration 0014) in
            the Supabase SQL Editor to seed Nigeria&apos;s 207 cities.
          </p>
        )}

        <div className="mt-3 max-h-[28rem] overflow-x-auto overflow-y-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr>
                <th className={thCls}>Name</th>
                <th className={thCls}>State</th>
                <th className={thCls}>Order</th>
                <th className={thCls}>Live</th>
                <th className={thCls}></th>
              </tr>
            </thead>
            <tbody>
              {cities
                .filter((c) => !cityFilter || c.region_id === cityFilter)
                .map((c) => (
                  <tr key={c.id} className="border-t border-zinc-100">
                    <td className="px-2 py-1.5">
                      <input
                        value={c.name}
                        onChange={(e) => updCity(c.id, { name: e.target.value })}
                        className={inputCls}
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <select
                        value={c.region_id}
                        onChange={(e) =>
                          updCity(c.id, { region_id: e.target.value })
                        }
                        className={inputCls}
                      >
                        {regions.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="number"
                        value={c.sort_order}
                        onChange={(e) =>
                          updCity(c.id, { sort_order: Number(e.target.value) })
                        }
                        className={`${inputCls} w-16`}
                      />
                    </td>
                    <td className="px-2 py-1.5 text-center">
                      <input
                        type="checkbox"
                        checked={c.active}
                        onChange={(e) =>
                          updCity(c.id, { active: e.target.checked })
                        }
                      />
                    </td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-right">
                      <GhostButton
                        busy={busy}
                        onClick={() =>
                          call(
                            "admin_save_city",
                            {
                              p_id: c.id,
                              p_region_id: c.region_id,
                              p_name: c.name,
                              p_sort_order: c.sort_order,
                              p_active: c.active,
                            },
                            "City saved — ads using the old name were updated.",
                          )
                        }
                      >
                        Save
                      </GhostButton>{" "}
                      <DangerButton
                        busy={busy}
                        onClick={() => {
                          if (
                            !confirm(
                              `Delete "${c.name}"? (Only possible if no ads use it — you can deactivate instead.)`,
                            )
                          )
                            return;
                          call(
                            "admin_delete_city",
                            { p_id: c.id },
                            "City deleted.",
                          );
                        }}
                      >
                        Delete
                      </DangerButton>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-zinc-400">
          Renaming a city updates every ad that starts with
          &quot;City, State&quot;; a city still used by ads can only be
          deactivated, not deleted.
        </p>
      </section>
    </div>
  );
}
