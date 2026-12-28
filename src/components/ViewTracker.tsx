"use client";

import { useEffect, useRef } from "react";
import { useAuth } from "@/lib/auth";

/**
 * Fires exactly one view beacon when a listing page mounts (0021).
 * The owner's own visits never count; a session that is still
 * resolving waits so the owner check can happen first. Best effort:
 * a failed count must never affect the page.
 */
export default function ViewTracker({
  listingId,
  ownerId,
}: {
  listingId: string;
  ownerId: string;
}) {
  const { user, loading } = useAuth();
  const sent = useRef(false);

  useEffect(() => {
    if (loading || sent.current) return;
    if (user?.id === ownerId) return; // sellers don't inflate their own stats
    sent.current = true;
    (async () => {
      try {
        await fetch("/api/track", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: listingId, kind: "view" }),
          keepalive: true,
        });
      } catch {
        // counting is best-effort
      }
    })();
  }, [loading, user, ownerId, listingId]);

  return null;
}
