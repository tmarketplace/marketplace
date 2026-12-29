"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

type Landmark = { id: string; name: string; hint?: string | null };

/**
 * Campus & landmark proximity tags (0026): multi-select chips ("📍 Near
 * UNILAG Main Gate"), max 3, shown on the post wizard's location step
 * and the edit form. Renders nothing until RUN-19 has seeded the
 * landmarks table — a missing table is a silent no-op, same as the
 * other RUN-gated UI.
 */
export default function LandmarkPicker({
  selected,
  onChange,
}: {
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  const [landmarks, setLandmarks] = useState<Landmark[]>([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from("landmarks")
        .select("id, name, hint")
        .eq("active", true)
        .order("sort_order")
        .order("name");
      if (!cancelled && !error && data) setLandmarks(data);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (landmarks.length === 0) return null;

  const toggle = (id: string) => {
    if (selected.includes(id)) {
      onChange(selected.filter((x) => x !== id));
    } else if (selected.length < 3) {
      onChange([...selected, id]);
    }
  };

  return (
    <div>
      <p className="text-sm font-semibold text-zinc-800">
        Near a campus or landmark?{" "}
        <span className="font-normal text-zinc-500">
          (optional — pick up to 3)
        </span>
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {landmarks.map((lm) => {
          const on = selected.includes(lm.id);
          return (
            <button
              key={lm.id}
              type="button"
              onClick={() => toggle(lm.id)}
              aria-pressed={on}
              title={lm.hint ?? undefined}
              className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                on
                  ? "border-emerald-500 bg-emerald-600 text-white"
                  : "border-zinc-200 bg-white text-zinc-700 hover:border-emerald-300"
              }`}
            >
              📍 Near {lm.name}
            </button>
          );
        })}
      </div>
      {selected.length >= 3 && (
        <p className="mt-1.5 text-[11px] text-zinc-500">
          3 tags max — tap one to remove it.
        </p>
      )}
    </div>
  );
}
