"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import UnreadBadge from "@/components/UnreadBadge";

export default function Header() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [open, setOpen] = useState(false);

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
          <Link href="/pricing" className={linkCls}>
            Pricing
          </Link>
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
            <Link href="/pricing" onClick={() => setOpen(false)} className="rounded-lg px-2 py-2.5 text-sm font-medium text-zinc-700 hover:bg-zinc-50">
              Pricing
            </Link>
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
    </header>
  );
}