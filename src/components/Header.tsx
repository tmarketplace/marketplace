"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "@/lib/auth";
import { usePricingPublic } from "@/lib/pricing";
import { supabase } from "@/lib/supabase";
import UnreadBadge from "@/components/UnreadBadge";

// RUN-26 — Tony's WhatsApp line for the Buy For Me handoff.
const BUY_FOR_ME_WA = "https://wa.me/2348074444607";

export default function Header() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  // Pricing links vanish while /pricing is switched off (admin, RUN-34).
  const pricingPublic = usePricingPublic();

  // Buy For Me (Phase 4): form modal → best-effort insert into
  // buy_for_me_requests (anon insert allowed by RUN-26) → WhatsApp
  // opens either way, so a missing table never blocks the handoff.
  const [buyOpen, setBuyOpen] = useState(false);
  const [bf, setBf] = useState({
    name: "",
    city: "",
    item: "",
    specs: "",
    budget: "",
    whatsapp: "",
  });
  const [bfState, setBfState] = useState<"idle" | "busy" | "done">("idle");
  const [bfError, setBfError] = useState("");

  useEffect(() => {
    if (!buyOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setBuyOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [buyOpen]);

  // Browse batch — any page can open the modal with a window event
  // (the Buy For Me callout on /listings dispatches "tonlists:buyforme").
  useEffect(() => {
    function onOpen() {
      setBuyOpen(true);
    }
    window.addEventListener("tonlists:buyforme", onOpen);
    return () => window.removeEventListener("tonlists:buyforme", onOpen);
  }, []);

  async function submitBuyForMe(e: FormEvent) {
    e.preventDefault();
    const item = bf.item.trim();
    const budget = Number(bf.budget);
    const name = bf.name.trim();
    const city = bf.city.trim();
    const wa = bf.whatsapp.trim();
    const specs = bf.specs.trim();
    if (item.length < 2) return setBfError("Please say what we should buy.");
    if (!Number.isFinite(budget) || budget <= 0)
      return setBfError("Please enter your budget in naira.");
    if (city.length < 2) return setBfError("Please enter your city.");
    if (name.length < 2) return setBfError("Please enter your name.");
    if (wa.length < 7 || wa.length > 20)
      return setBfError("Please enter your WhatsApp number (7–20 characters).");
    setBfError("");
    setBfState("busy");
    // Best effort — pre-RUN-26 this insert errors into the void.
    await supabase.from("buy_for_me_requests").insert({
      item_name: item.slice(0, 200),
      specs: specs ? specs.slice(0, 2000) : null,
      budget_naira: budget,
      city: city.slice(0, 100),
      buyer_name: name.slice(0, 100),
      whatsapp: wa,
    });
    const text =
      `🔎 Buy For Me request — ${item} (₦${budget.toLocaleString()}) in ${city}. ` +
      `Buyer: ${name}, WhatsApp: ${wa}.` +
      (specs ? ` Specs: ${specs}` : "");
    window.open(
      `${BUY_FOR_ME_WA}?text=${encodeURIComponent(text)}`,
      "_blank",
      "noopener",
    );
    setBfState("done");
  }

  async function signOut() {
    await supabase.auth.signOut();
    setOpen(false);
    router.push("/");
    router.refresh();
  }

  const linkCls =
    "text-sm font-medium text-zinc-600 hover:text-emerald-700 transition-colors";

  return (
    <header className="sticky top-0 z-30 border-b border-zinc-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
        <Link href="/" className="text-xl font-extrabold tracking-tight">
          Tonlists<span className="text-emerald-600">.</span>
        </Link>

        {/* Desktop nav */}
        <nav className="hidden items-center gap-5 sm:flex">
          <Link href="/listings" className={linkCls}>
            Browse
          </Link>
          {pricingPublic && (
            <Link href="/pricing" className={linkCls}>
              Pricing
            </Link>
          )}
          <button
            onClick={() => setBuyOpen(true)}
            className={`${linkCls} cursor-pointer`}
          >
            🔎 Buy For Me
          </button>
          {!loading && user ? (
            <>
              <Link href="/chat" className={`relative ${linkCls}`}>
                Chat
                <UnreadBadge />
              </Link>
              <Link href="/following" className={linkCls}>
                Following
              </Link>
              <Link href="/saved" className={linkCls}>
                Saved
              </Link>
              <Link href="/my-ads" className={linkCls}>
                My ads
              </Link>
              <button onClick={signOut} className={linkCls}>
                Sign out
              </button>
              <Link href="/post" className="btn btn-primary">
                <span className="hidden md:inline">Post an Ad — Free</span>
                <span className="md:hidden">Post</span>
              </Link>
            </>
          ) : (
            <>
              {!loading && (
                <Link href="/login" className={linkCls}>
                  Sign in
                </Link>
              )}
              <Link href="/signup" className="btn btn-primary">
                Join Free
              </Link>
            </>
          )}
        </nav>

        {/* Mobile: post button + menu toggle */}
        <div className="flex items-center gap-2 sm:hidden">
          <Link href="/post" className="btn btn-primary px-3 py-2 text-xs">
            Post
          </Link>
          <button
            aria-label="Menu"
            onClick={() => setOpen((v) => !v)}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-zinc-200 text-zinc-700"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              {open ? (
                <path d="M6 6l12 12M18 6L6 18" />
              ) : (
                <path d="M4 7h16M4 12h16M4 17h16" />
              )}
            </svg>
          </button>
        </div>
      </div>

      {/* Mobile menu */}
      {open && (
        <nav className="border-t border-zinc-100 bg-white px-4 py-3 sm:hidden">
          <div className="flex flex-col gap-1">
            <Link href="/listings" onClick={() => setOpen(false)} className="rounded-lg px-2 py-2.5 text-sm font-medium text-zinc-700 hover:bg-zinc-50">
              Browse
            </Link>
            {pricingPublic && (
              <Link href="/pricing" onClick={() => setOpen(false)} className="rounded-lg px-2 py-2.5 text-sm font-medium text-zinc-700 hover:bg-zinc-50">
                Pricing
              </Link>
            )}
            <button
              onClick={() => {
                setOpen(false);
                setBuyOpen(true);
              }}
              className="rounded-lg px-2 py-2.5 text-left text-sm font-medium text-zinc-700 hover:bg-zinc-50"
            >
              🔎 Buy For Me
            </button>
            {!loading && user ? (
              <>
                <Link href="/chat" onClick={() => setOpen(false)} className="relative rounded-lg px-2 py-2.5 text-sm font-medium text-zinc-700 hover:bg-zinc-50">
                  Chat
                  <UnreadBadge />
                </Link>
                <Link href="/following" onClick={() => setOpen(false)} className="rounded-lg px-2 py-2.5 text-sm font-medium text-zinc-700 hover:bg-zinc-50">
                  Following
                </Link>
                <Link href="/saved" onClick={() => setOpen(false)} className="rounded-lg px-2 py-2.5 text-sm font-medium text-zinc-700 hover:bg-zinc-50">
                  Saved
                </Link>
                <Link href="/my-ads" onClick={() => setOpen(false)} className="rounded-lg px-2 py-2.5 text-sm font-medium text-zinc-700 hover:bg-zinc-50">
                  My ads
                </Link>
                {/* Profile has no route of its own — the public seller page
                    is the profile (Tony, 1 Jan: bottom nav took the slot). */}
                <Link href={`/seller/${user.id}`} onClick={() => setOpen(false)} className="rounded-lg px-2 py-2.5 text-sm font-medium text-zinc-700 hover:bg-zinc-50">
                  👤 My profile
                </Link>
                <button onClick={signOut} className="rounded-lg px-2 py-2.5 text-left text-sm font-medium text-zinc-700 hover:bg-zinc-50">
                  Sign out
                </button>
              </>
            ) : (
              <>
                <Link href="/login" onClick={() => setOpen(false)} className="rounded-lg px-2 py-2.5 text-sm font-medium text-zinc-700 hover:bg-zinc-50">
                  Sign in
                </Link>
                <Link href="/signup" onClick={() => setOpen(false)} className="rounded-lg px-2 py-2.5 text-sm font-medium text-zinc-700 hover:bg-zinc-50">
                  Join Free
                </Link>
              </>
            )}
          </div>
        </nav>
      )}

      {/* Buy For Me modal (Phase 4) — anyone can send one (RUN-26
          allows anonymous inserts); Esc / backdrop / ✕ all close it.
          Portalled to <body>: the header's backdrop-blur is a containing
          block for position:fixed, which squashed the modal into the
          header strip (Tony, 30 Dec). */}
      {buyOpen && createPortal(
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setBuyOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Buy For Me"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-lg font-extrabold tracking-tight">
                  🔎 Buy For Me
                </h2>
                <p className="mt-0.5 text-xs text-zinc-500">
                  Can&apos;t find it on Tonlists? Tell us what you need —
                  we&apos;ll source it and continue with you on WhatsApp.
                </p>
              </div>
              <button
                aria-label="Close"
                onClick={() => setBuyOpen(false)}
                className="shrink-0 rounded-full border border-zinc-200 px-2.5 py-0.5 text-zinc-500 hover:text-zinc-900"
              >
                ✕
              </button>
            </div>

            {bfState === "done" ? (
              <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm leading-relaxed text-emerald-800">
                ✅ Request logged — WhatsApp is opening with your details.
                Send that message and we&apos;ll take it from there.
              </div>
            ) : (
              <form
                onSubmit={submitBuyForMe}
                className="mt-4 flex flex-col gap-3"
              >
                <label className="text-xs font-semibold text-zinc-700">
                  What should we buy? *
                  <input
                    type="text"
                    required
                    maxLength={200}
                    value={bf.item}
                    onChange={(e) => setBf({ ...bf, item: e.target.value })}
                    placeholder="e.g. iPhone 14 Pro Max 256GB"
                    className="field mt-1"
                  />
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="text-xs font-semibold text-zinc-700">
                    Budget (₦) *
                    <input
                      type="number"
                      required
                      min={1}
                      value={bf.budget}
                      onChange={(e) => setBf({ ...bf, budget: e.target.value })}
                      placeholder="250000"
                      className="field mt-1"
                    />
                  </label>
                  <label className="text-xs font-semibold text-zinc-700">
                    City *
                    <input
                      type="text"
                      required
                      maxLength={100}
                      value={bf.city}
                      onChange={(e) => setBf({ ...bf, city: e.target.value })}
                      placeholder="Lagos"
                      className="field mt-1"
                    />
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <label className="text-xs font-semibold text-zinc-700">
                    Your name *
                    <input
                      type="text"
                      required
                      maxLength={100}
                      value={bf.name}
                      onChange={(e) => setBf({ ...bf, name: e.target.value })}
                      placeholder="Ada O."
                      className="field mt-1"
                    />
                  </label>
                  <label className="text-xs font-semibold text-zinc-700">
                    WhatsApp *
                    <input
                      type="text"
                      required
                      maxLength={20}
                      value={bf.whatsapp}
                      onChange={(e) =>
                        setBf({ ...bf, whatsapp: e.target.value })
                      }
                      placeholder="0803 123 4567"
                      className="field mt-1"
                    />
                  </label>
                </div>
                <label className="text-xs font-semibold text-zinc-700">
                  Extra details
                  <textarea
                    rows={2}
                    maxLength={2000}
                    value={bf.specs}
                    onChange={(e) => setBf({ ...bf, specs: e.target.value })}
                    placeholder="Colour, version, deadline… (optional)"
                    className="field mt-1 resize-none"
                  />
                </label>
                {bfError && (
                  <p className="text-xs font-medium text-red-600">{bfError}</p>
                )}
                <button
                  type="submit"
                  disabled={bfState === "busy"}
                  className="btn btn-primary w-full py-2.5 disabled:opacity-60"
                >
                  {bfState === "busy" ? "Sending…" : "Send on WhatsApp →"}
                </button>
              </form>
            )}
          </div>
        </div>
      , document.body)}
    </header>
  );
}