"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import {
  listingImages,
  listingImageUrl,
  priceLabel,
  type Listing,
} from "@/lib/listings";
import { popupQuickMessages } from "@/lib/quick-messages";

/**
 * "Chat with seller" (0024): the button no longer creates a thread —
 * it opens a popup with quick messages, and the conversation is born
 * together with its FIRST message via send_first_message() (atomic:
 * no more empty chats lingering in either inbox). Sending fires the
 * click beacon (0021) on button press and the new-message email
 * (Phase C, key-gated) on success, then navigates to the thread.
 *
 * 0026: the sticky mobile bar runs TWO actions side by side — the
 * primary Chat button and a dark "Make an offer" button whose popup
 * opens with the offer line pre-filled. `shopperOnly` hides the second
 * one for guests/owners so those states never render twice.
 */
export default function ChatButton({
  listing,
  compact = false,
  label,
  preset,
  dark = false,
  grow = false,
  shopperOnly = false,
}: {
  listing: Listing;
  /** Smaller variant used inside the sticky mobile contact bar. */
  compact?: boolean;
  /** Button text override (e.g. "🤝 Make an offer"). */
  label?: string;
  /** Text pre-filled into the composer each time the popup opens. */
  preset?: string;
  /** Dark high-contrast variant (the sticky bar's second action). */
  dark?: boolean;
  /** Fill the available width (side-by-side sticky buttons). */
  grow?: boolean;
  /** Render nothing for guests/owners — only shoppers see this action. */
  shopperOnly?: boolean;
}) {
  const { user, session, loading } = useAuth();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pad = `${compact ? "px-4 py-2.5 text-sm" : "w-full px-5 py-3 text-sm"}${grow ? " flex-1 text-center" : ""}`;

  // Esc closes the popup (hooks stay above the early returns).
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (loading) {
    return (
      <div
        className={`animate-pulse rounded-full bg-zinc-200 ${
          grow ? "h-10 flex-1" : compact ? "h-10 w-full" : "h-12 w-full"
        }`}
      />
    );
  }

  // Not signed in → send to signup (keeps the listing as context).
  // The secondary offer button stays hidden — one signup link is enough.
  if (!user) {
    if (shopperOnly) return null;
    return (
      <Link
        href="/signup"
        className={`block rounded-full bg-emerald-600 text-center font-semibold text-white hover:bg-emerald-700 ${pad}`}
      >
        💬 Sign up to chat
      </Link>
    );
  }

  // Own listing → no chat with yourself (the primary button says so;
  // the secondary action would just repeat it).
  if (user.id === listing.user_id) {
    if (shopperOnly) return null;
    return (
      <div
        className={`rounded-full border border-zinc-200 bg-zinc-50 text-center font-medium text-zinc-500 ${pad}`}
      >
        This is your ad
      </div>
    );
  }

  const thumb = listingImageUrl(listingImages(listing)[0] ?? null);

  function openPopup() {
    // Count the contact attempt for the seller's stats (0021) —
    // "Chat with seller" was pressed, same as before the popup.
    fetch("/api/track", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: listing.id, kind: "click" }),
      keepalive: true,
    }).catch(() => {});
    setError(null);
    setText(preset ?? ""); // "Make an offer" opens with its line ready
    setOpen(true);
  }

  async function send() {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    setError(null);
    try {
      // 0024: one atomic call — the thread is born together with its
      // first message, so an empty chat can never exist again.
      const { data, error: rpcError } = await supabase.rpc(
        "send_first_message",
        { p_listing_id: listing.id, p_body: body },
      );
      if (rpcError) throw new Error(rpcError.message);
      const row = Array.isArray(data) ? data[0] : data;
      if (!row?.conversation_id) throw new Error("Could not send message.");

      // Tell the seller by email (fire-and-forget — /api/notify
      // re-verifies ownership server-side; key-gated until Phase C).
      if (session?.access_token) {
        fetch("/api/notify", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({
            event: "message",
            message_id: row.message_id,
          }),
        }).catch(() => {});
      }

      router.push(`/chat/${row.conversation_id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send message.");
      setBusy(false);
    }
  }

  const popup =
    open && typeof document !== "undefined"
      ? createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Message the seller"
            className="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
          >
            <button
              aria-label="Close"
              onClick={() => setOpen(false)}
              className="absolute inset-0 bg-black/40"
            />
            <div className="relative z-10 w-full max-w-lg rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl">
              <div className="flex items-start gap-3 border-b border-zinc-100 pb-4">
                {thumb && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={thumb}
                    alt=""
                    className="h-11 w-11 shrink-0 rounded-xl object-cover"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-zinc-900">
                    Message the seller
                  </p>
                  <p className="mt-0.5 truncate text-xs text-zinc-500">
                    {listing.title} · {priceLabel(listing)}
                  </p>
                </div>
                <button
                  onClick={() => setOpen(false)}
                  aria-label="Close"
                  className="shrink-0 rounded-full p-1.5 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-600"
                >
                  ✕
                </button>
              </div>

              <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                Quick message — tap to edit
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {popupQuickMessages(listing.price).map((q) => (
                  <button
                    key={q.label}
                    onClick={() => setText(q.text)}
                    className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 transition hover:border-emerald-300"
                  >
                    {q.label}
                  </button>
                ))}
              </div>

              <textarea
                autoFocus
                rows={3}
                maxLength={5000}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Type your message…"
                className="mt-3 w-full resize-none rounded-xl border border-zinc-200 p-3 text-sm text-zinc-800 placeholder:text-zinc-400 focus:border-emerald-500 focus:outline-none"
              />

              {error && (
                <div className="mt-2 rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-700">
                  {error}
                </div>
              )}

              <div className="mt-3 flex justify-end gap-2">
                <button
                  onClick={() => setOpen(false)}
                  className="rounded-full px-4 py-2.5 text-sm font-semibold text-zinc-500 transition hover:bg-zinc-100"
                >
                  Cancel
                </button>
                <button
                  onClick={send}
                  disabled={!text.trim() || busy}
                  className="rounded-full bg-emerald-600 px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60"
                >
                  {busy ? "Sending…" : "Send message"}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <div className={grow ? "flex flex-1" : compact ? "" : "mt-5"}>
        <button
          onClick={openPopup}
          className={`rounded-full font-semibold text-white ${dark ? "bg-zinc-900 hover:bg-zinc-800" : "bg-emerald-600 hover:bg-emerald-700"} ${pad}`}
        >
          {label ?? "💬 Chat with seller"}
        </button>
      </div>
      {popup}
    </>
  );
}
