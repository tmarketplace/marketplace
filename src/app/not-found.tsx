import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex flex-1 items-center justify-center bg-zinc-50 px-4 py-20">
      <div className="w-full max-w-md card p-8 text-center">
        <p className="text-5xl">🧭</p>
        <p className="mt-4 text-4xl font-extrabold tracking-tight text-zinc-900">
          404
        </p>
        <h1 className="mt-2 text-lg font-bold text-zinc-900">
          This page doesn&apos;t exist
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-zinc-600">
          The link may be mistyped, or the ad was sold, edited or removed.
        </p>

        <div className="mt-6 flex flex-col gap-2">
          <Link
            href="/listings"
            className="btn btn-primary"
          >
            Browse ads
          </Link>
          <Link
            href="/"
            className="btn btn-ghost"
          >
            Back to home
          </Link>
        </div>

        <p className="mt-5 text-xs text-zinc-500">
          Looking to sell instead?{" "}
          <Link
            href="/post"
            className="font-semibold text-emerald-700 hover:underline"
          >
            Post a free ad →
          </Link>
        </p>
      </div>
    </div>
  );
}
