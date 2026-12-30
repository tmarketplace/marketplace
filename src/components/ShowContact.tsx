"use client";

import { useState } from "react";

/**
 * "Show contact" (Wave 2, Jiji parity): reveal the seller's phone
 * behind a tap and call back with one press (tel:). The ad page only
 * renders this when the seller HAS a phone — no phone means chat-only,
 * exactly as the site worked before.
 *
 * Phase 5 — the reveal fires a kind="click" beacon (the "lead" count
 * on My ads): a shopper asking for the number IS the lead. Best effort,
 * never blocks the reveal.
 */
export default function ShowContact({
  phone,
  listingId,
}: {
  phone: string;
  listingId: string;
}) {
  const [shown, setShown] = useState(false);
  const tel = phone.replace(/[^\d+]/g, "");

  function reveal() {
    setShown(true);
    void fetch("/api/track", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: listingId, kind: "click" }),
      keepalive: true,
    }).catch(() => {
      // counting is best-effort
    });
  }

  return (
    <div className="mt-3 rounded-xl border border-zinc-200 bg-white p-3">
      {!shown ? (
        <button
          type="button"
          onClick={reveal}
          className="btn btn-ghost w-full py-2.5 text-sm"
        >
          📞 Show contact
        </button>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <a
            href={`tel:${tel}`}
            className="text-sm font-semibold text-emerald-700 hover:underline"
          >
            {phone}
          </a>
          <a href={`tel:${tel}`} className="btn btn-primary py-2 text-xs">
            ☎ Call back
          </a>
        </div>
      )}
    </div>
  );
}
