"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";

// Browse batch — the save/heart toggle on every listing card.
//
// One shared set of YOUR saved ids per page load: the first mounted
// heart fetches them (single query), every other card reads the cache,
// so a 24-card grid costs 1 request instead of 24. Saves stay
// RLS-private (only your own rows ever come back). Pre-RUN-16 the
// table doesn't exist: the read lands on an empty set and a click
// simply doesn't persist — cards keep working either way (the same
// graceful behaviour as the ad page's SaveButton).
let savedIds: Set<string> | null = null;
let loadingIds = false;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function mark(listingId: string, saved: boolean) {
  if (!savedIds) savedIds = new Set();
  if (saved) savedIds.add(listingId);
  else savedIds.delete(listingId);
  emit();
}

async function ensureLoaded(userId: string) {
  if (savedIds !== null || loadingIds) return;
  loadingIds = true;
  try {
    const { data, error } = await supabase
      .from("saves")
      .select("listing_id")
      .eq("user_id", userId);
    // error → empty set: shows "not saved" and never crashes (SaveButton parity)
    savedIds = new Set(
      (error ? [] : (data ?? []).map((r) => r.listing_id as string)),
    );
    emit();
  } finally {
    loadingIds = false;
  }
}

export default function SaveHeart({ listingId }: { listingId: string }) {
  const { user } = useAuth();
  const [, setTick] = useState(0);
  const [busy, setBusy] = useState(false);

  // Re-render every card when the shared cache changes.
  useEffect(() => subscribe(() => setTick((n) => n + 1)), []);
  useEffect(() => {
    if (user) void ensureLoaded(user.id);
  }, [user]);

  const saved = savedIds?.has(listingId) ?? false;

  async function toggle(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (!user || busy) return;
    const next = !saved;
    mark(listingId, next); // optimistic — rolls back if the write fails
    setBusy(true);
    let failed = false;
    if (next) {
      const { error } = await supabase.from("saves").upsert(
        { user_id: user.id, listing_id: listingId },
        { onConflict: "user_id,listing_id", ignoreDuplicates: true },
      );
      failed = !!error;
    } else {
      const { error } = await supabase
        .from("saves")
        .delete()
        .eq("user_id", user.id)
        .eq("listing_id", listingId);
      failed = !!error;
    }
    if (failed) mark(listingId, !next);
    setBusy(false);
  }

  const cls =
    "absolute left-2 top-2 z-10 flex h-8 w-8 items-center justify-center rounded-full border border-zinc-200 bg-white/95 text-sm shadow-sm transition hover:scale-110";

  if (!user) {
    return (
      <Link
        href="/signup"
        aria-label="Sign up to save ads"
        className={`${cls} text-zinc-600 hover:text-emerald-600`}
      >
        ♡
      </Link>
    );
  }

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={busy}
      aria-pressed={saved}
      aria-label={saved ? "Saved — tap to remove" : "Save this ad"}
      className={`${cls} disabled:opacity-60`}
    >
      <span className={saved ? "text-emerald-600" : "text-zinc-600"}>
        {saved ? "♥" : "♡"}
      </span>
    </button>
  );
}
