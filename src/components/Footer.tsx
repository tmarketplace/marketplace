"use cache";

import Link from "next/link";

export default async function Footer() {
  return (
    <footer className="mt-16 border-t border-zinc-200 bg-white">
      <div className="mx-auto max-w-6xl px-4 py-8 text-sm text-zinc-600">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="font-semibold text-zinc-900">
              Marketplace<span className="text-emerald-600">.</span>
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              Free classified ads — buy &amp; sell near you.
            </p>
          </div>

          <nav className="flex flex-wrap items-center gap-4 text-xs sm:text-sm">
            <Link href="/listings" className="hover:text-zinc-900">
              Browse
            </Link>
            <Link href="/post" className="hover:text-zinc-900">
              Post an Ad
            </Link>
            <Link href="/privacy" className="hover:text-zinc-900">
              Privacy
            </Link>
            <Link href="/terms" className="hover:text-zinc-900">
              Terms
            </Link>
          </nav>
        </div>

        <p className="mt-6 text-xs text-zinc-400">
          © {new Date().getFullYear()} Marketplace. Meet in public places,
          inspect items before paying, and never send money in advance.
        </p>
      </div>
    </footer>
  );
}
