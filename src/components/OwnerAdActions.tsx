"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";

/**
 * Owner-only control on the ad page (Wave 2, Jiji parity): "Mark
 * unavailable" hides the ad from buyers — status -> sold, the same
 * state My ads' "Mark sold" uses, so every filter, banner and tab
 * already knows how to treat it — and "Make available again" relists
 * it. Renders nothing for everyone else: the server never has to know
 * who is looking.
 */
export default function OwnerAdActions({
  listingId,
  ownerId,
  status,
}: {
  listingId: string;
  ownerId: string;
  status: string;
}) {
  const { user } = useAuth();
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  if (!user || user.id !== ownerId) return null;
  const unavailable = status === "sold";

  async function toggle() {
    setBusy(true);
    const next = unavailable ? "active" : "sold";
    const { error } = await supabase
      .from("listings")
      .update({ status: next })
      .eq("id", listingId)
      .eq("user_id", ownerId);
    setBusy(false);
    if (!error) router.refresh();
  }

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={busy}
      className="btn btn-ghost w-full py-2.5 text-xs"
    >
      {unavailable ? "✓ Make available again" : "⛔ Mark unavailable"}
    </button>
  );
}
