"use cache";

import Link from "next/link";

export default async function Footer() {
  return (
    <footer className="mt-16 border-t border-zinc-200 bg-white">
      <div className="mx-auto max-w-6xl px-4 py-10 text-sm text-zinc-600">
        <div className="flex flex-wrap items-start justify-between gap-8">
          <div className="max-w-xs">
            <p className="text-lg font-extrabold text-zinc-900">
              Tonlists<span className="text-emerald-600">.</span>
            </p>
            <p className="mt-2 text-xs leading-relaxed text-zinc-500">
              Free classified ads across Nigeria. List anything, find
              everything — chat directly and meet safely near you.
            </p>
          </div>

          <nav className="grid grid-cols-2 gap-x-10 gap-y-2 text-xs sm:text-sm">
            <Link href="/listings" className="hover:text-emerald-700">
              Browse ads
            </Link>
            <Link href="/pricing" className="hover:text-emerald-700">
              Pricing
            </Link>
            <Link href="/post" className="hover:text-emerald-700">
              Post an Ad
            </Link>
            <Link href="/my-ads" className="hover:text-emerald-700">
              My ads
            </Link>
            <Link href="/chat" className="hover:text-emerald-700">
              Chat
            </Link>
            <Link href="/privacy" className="hover:text-emerald-700">
              Privacy
            </Link>
            <Link href="/terms" className="hover:text-emerald-700">
              Terms
            </Link>
          </nav>
        </div>

        <div className="mt-8 rounded-xl border border-emerald-100 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
          <strong className="font-semibold">Stay safe:</strong> Meet in public
          places, inspect items before paying, and never send money in advance.
        </div>

        <p className="mt-6 text-xs text-zinc-400">
          © {new Date().getFullYear()} Tonlists. All rights reserved.
        </p>
      </div>
    </footer>
  );
}