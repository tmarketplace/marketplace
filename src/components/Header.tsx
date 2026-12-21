"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import UnreadBadge from "@/components/UnreadBadge";

export default function Header() {
  const { user, loading } = useAuth();
  const router = useRouter();

  async function signOut() {
    await supabase.auth.signOut();
    router.push("/");
    router.refresh();
  }

  return (
    <header className="bg-white border-b border-zinc-200 sticky top-0 z-10">
      <div className="mx-auto max-w-6xl px-4 py-3 flex items-center justify-between gap-4">
        <Link href="/" className="text-xl font-bold tracking-tight">
          Marketplace<span className="text-emerald-600">.</span>
        </Link>
        <nav className="flex items-center gap-3 text-sm font-medium">
          <Link
            href="/listings"
            className="hidden sm:inline text-zinc-600 hover:text-zinc-900"
          >
            Browse
          </Link>
          {!loading && user ? (
            <>
              <Link
                href="/chat"
                className="relative text-zinc-600 hover:text-zinc-900"
              >
                Chat
                <UnreadBadge />
              </Link>
              <Link
                href="/my-ads"
                className="hidden sm:inline text-zinc-600 hover:text-zinc-900"
              >
                My ads
              </Link>
              <button
                onClick={signOut}
                className="text-zinc-600 hover:text-zinc-900"
              >
                Sign out
              </button>
              <Link
                href="/post"
                className="rounded-full bg-emerald-600 px-4 py-2 text-white hover:bg-emerald-700"
              >
                <span className="hidden sm:inline">Post an Ad — Free</span>
                <span className="sm:hidden">Post</span>
              </Link>
            </>
          ) : (
            <>
              {!loading && (
                <Link
                  href="/login"
                  className="text-zinc-600 hover:text-zinc-900"
                >
                  Sign in
                </Link>
              )}
              <Link
                href="/signup"
                className="rounded-full bg-emerald-600 px-4 py-2 text-white hover:bg-emerald-700"
              >
                Join Free
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
