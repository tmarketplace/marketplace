"use client";

import { useState } from "react";

/**
 * Share this ad (0023): WhatsApp, X, Facebook and copy-link. The
 * URLs are built at click time from window.location.origin, so the
 * same buttons work on the draft, the live site and — later — a
 * custom domain, with no redeploy. The link preview itself is the
 * static opengraph-image, already wired for WhatsApp/X/Facebook.
 */
export default function ShareButtons({
  title,
  path,
}: {
  title: string;
  path: string;
}) {
  const [copied, setCopied] = useState(false);

  const fullUrl = () => `${window.location.origin}${path}`;

  function open(network: "whatsapp" | "x" | "facebook") {
    const text = encodeURIComponent(`${title} on Tonlists`);
    const url = encodeURIComponent(fullUrl());
    const href =
      network === "whatsapp"
        ? `https://wa.me/?text=${text}%20${url}`
        : network === "x"
          ? `https://twitter.com/intent/tweet?text=${text}&url=${url}`
          : `https://www.facebook.com/sharer/sharer.php?u=${url}`;
    window.open(href, "_blank", "noopener,noreferrer");
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(fullUrl());
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard unavailable (http, old browser) — the button just
      // does nothing rather than throwing at the reader
    }
  }

  const pill =
    "inline-flex items-center justify-center rounded-full px-3 py-1.5 text-xs font-semibold text-white transition";

  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-4">
      <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-zinc-500">
        <span aria-hidden>↗</span> Share this ad
      </p>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <button
          onClick={() => open("whatsapp")}
          className={`${pill} bg-[#25D366] hover:bg-[#1fb855]`}
        >
          WhatsApp
        </button>
        <button
          onClick={() => open("x")}
          className={`${pill} bg-zinc-900 hover:bg-zinc-700`}
        >
          X
        </button>
        <button
          onClick={() => open("facebook")}
          className={`${pill} bg-[#1877F2] hover:bg-[#1465c9]`}
        >
          Facebook
        </button>
        <button
          onClick={copy}
          className="inline-flex items-center justify-center rounded-full border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 transition hover:border-zinc-400"
        >
          {copied ? "✓ Copied" : "Copy link"}
        </button>
      </div>
    </div>
  );
}
