"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import type { Listing } from "@/lib/listings";

export default function ChatButton({
  listing,
  compact = false,
}: {
  listing: Listing;
  /** Smaller variant used inside the sticky mobile contact bar. */
  compact?: boolean;
}) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pad = compact ? "px-4 py-2.5 text-sm" : "w-full px-5 py-3 text-sm";

  if (loading) {
    return (
      <div
        className={`animate-pulse rounded-full bg-zinc-200 ${compact ? "h-10 w-full" : "h-12 w-full"}`}
      />
    );
  }

  // Not signed in → send to signup (keeps the listing as context)
  if (!user) {
    return (
      <Link
        href="/signup"
        className={`block rounded-full bg-emerald-600 text-center font-semibold text-white hover:bg-emerald-700 ${pad}`}
      >
        💬 Sign up to chat
      </Link>
    );
  }

  // Own listing → no chat with yourself
  if (user.id === listing.user_id) {
    return (
      <div
        className={`rounded-full border border-zinc-200 bg-zinc-50 text-center font-medium text-zinc-500 ${pad}`}
      >
        This is your ad
      </div>
    );
  }

  async function startChat() {
    setBusy(true);
    setError(null);

    // Count the contact attempt for the seller's stats (0021) —
    // best effort, keepalive so it survives the router.push below.
    fetch("/api/track", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: listing.id, kind: "click" }),
      keepalive: true,
    }).catch(() => {});

    try {
      // Reuse an existing thread for this listing+buyer, or create one
      const { data: existing, error: findError } = await supabase
        .from("conversations")
        .select("id")
        .eq("listing_id", listing.id)
        .eq("buyer_id", user!.id)
        .maybeSingle();

      if (findError) throw new Error(findError.message);

      if (existing) {
        router.push(`/chat/${existing.id}`);
        return;
      }

      const { data: created, error: createError } = await supabase
        .from("conversations")
        .insert({
          listing_id: listing.id,
          buyer_id: user!.id,
          seller_id: listing.user_id,
        })
        .select("id")
        .single();

      if (createError) throw new Error(createError.message);
      router.push(`/chat/${created.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start chat.");
      setBusy(false);
    }
  }

  return (
    <div className={compact ? "" : "mt-5"}>
      {error && (
        <div className="mb-2 rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-700">
          {error}
        </div>
      )}
      <button
        onClick={startChat}
        disabled={busy}
        className={`rounded-full bg-emerald-600 font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 ${pad}`}
      >
        {busy ? "Opening chat…" : "💬 Chat with seller"}
      </button>
    </div>
  );
}
