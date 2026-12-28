"use client";

import { useEffect, useRef } from "react";
import { useAuth } from "@/lib/auth";

/**
 * Fires exactly one view beacon when a page mounts: kind="view" for
 * a listing (0021), kind="profile" for a seller profile (0022).
 * The owner's own visits never count — for a profile the owner id
 * IS the profile id — and a session that is still resolving waits so
 * the owner check can happen first. Best effort: a failed count must
 * never affect the page.
 */
export default function ViewTracker({
  targetId,
  ownerId,
  kind,
}: {
  targetId: string;
  ownerId: string;
  kind: "view" | "profile";
}) {
  const { user, loading } = useAuth();
  const sent = useRef(false);

  useEffect(() => {
    if (loading || sent.current) return;
    if (user?.id === ownerId) return; // owners don't inflate their own stats
    sent.current = true;
    (async () => {
      try {
        await fetch("/api/track", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: targetId, kind }),
          keepalive: true,
        });
      } catch {
        // counting is best-effort
      }
    })();
  }, [loading, user, ownerId, targetId, kind]);

  return null;
}
