"use client";

// Client-side cache of premium_settings.pricing_page_public.
//
// Header, Footer, the homepage CTA and the boost buttons all ask the same
// one-bit question on every page, so it is read once per page load and kept
// in module state. Hidden (false) is the default, which means the server
// HTML is already correct before this ever resolves — nothing flashes into
// place while the pricing page is off.
//
// Server code (the /pricing layout) imports pricing-flag.ts directly; this
// file adds the hook and the write-through used by the admin switch.
import { useEffect, useState } from "react";
import { pricingPagePublic } from "@/lib/pricing-flag";

let cached: boolean | null = null; // null = not read yet
let pending: Promise<boolean> | null = null;
const listeners = new Set<(value: boolean) => void>();

function read(): Promise<boolean> {
  if (cached !== null) return Promise.resolve(cached);
  if (!pending) {
    pending = pricingPagePublic().then((value) => {
      cached = value;
      pending = null;
      listeners.forEach((listener) => listener(value));
      return value;
    });
  }
  return pending;
}

/** Update the cache after the admin flips the switch — no refetch, no flash. */
export function setPricingPublic(value: boolean) {
  cached = value;
  pending = null;
  listeners.forEach((listener) => listener(value));
}

/** `true` while the pricing page is public. Defaults to `false` until read. */
export function usePricingPublic(): boolean {
  const [value, setValue] = useState(cached ?? false);

  useEffect(() => {
    let alive = true;
    void read().then((next) => {
      if (alive) setValue(next);
    });
    const listener = (next: boolean) => setValue(next);
    listeners.add(listener);
    return () => {
      alive = false;
      listeners.delete(listener);
    };
  }, []);

  return value;
}
