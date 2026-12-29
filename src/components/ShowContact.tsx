"use client";

import { useState } from "react";

/**
 * "Show contact" (Wave 2, Jiji parity): reveal the seller's phone
 * behind a tap and call back with one press (tel:). The ad page only
 * renders this when the seller HAS a phone — no phone means chat-only,
 * exactly as the site worked before.
 */
export default function ShowContact({ phone }: { phone: string }) {
  const [shown, setShown] = useState(false);
  const tel = phone.replace(/[^\d+]/g, "");

  return (
    <div className="mt-3 rounded-xl border border-zinc-200 bg-white p-3">
      {!shown ? (
        <button
          type="button"
          onClick={() => setShown(true)}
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
