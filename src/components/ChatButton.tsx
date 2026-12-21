"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import type { Listing } from "@/lib/listings";

export default function ChatButton({ listing }: { listing: Listing }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (loading) {
    return (
      <div className="h-12 w-full animate-pulse rounded-full bg-zinc-200" />
    );
  }

  // Not signed in → send to signup (keeps the listing as context)
  if (!user) {
    return (
      <Link
        href="/signup"
        className="block w-full rounded-full bg-emerald-600 px-5 py-3 text-center text-sm font-semibold text-white hover:bg-emerald-700"
      >
        💬 Sign up to chat with seller
      </Link>
    );
  }

  // Own listing → no chat with yourself
  if (user.id === listing.user_id) {
    return (
      <div className="rounded-full border border-zinc-200 bg-zinc-50 px-5 py-3 text-center text-sm font-medium text-zinc-500">
        This is your ad
      </div>
    );
  }

  async function startChat() {
    setBusy(true);
    setError(null);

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
    <div>
      {error && (
        <div className="mb-2 rounded-lg bg-red-50 border border-red-200 p-2 text-xs text-red-700">
          {error}
        </div>
      )}
      <button
        onClick={startChat}
        disabled={busy}
        className="w-full rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
      >
        {busy ? "Opening chat…" : "💬 Chat with seller"}
      </button>
    </div>
  );
}
