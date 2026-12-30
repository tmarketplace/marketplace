"use client";

/**
 * Browse batch — "Buy For Me" sourcing callout: renders at the bottom
 * of the listings grid and in the 0-results state. The button opens
 * the Header's modal through a window event, so the site keeps exactly
 * one Buy For Me modal (Header.tsx listens for "tonlists:buyforme").
 */
export default function BuyForMeCallout({
  className = "",
}: {
  className?: string;
}) {
  return (
    <div
      className={`rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center sm:p-8 ${className}`}
    >
      <p className="text-3xl" aria-hidden>
        🔎
      </p>
      <h2 className="mt-2 text-lg font-extrabold tracking-tight text-zinc-900 sm:text-xl">
        Can&apos;t find the exact item you&apos;re looking for?
      </h2>
      <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-zinc-600">
        Tell us what you need and your budget—our sourcing team will find,
        verify, and get your exact order delivered to you.
      </p>
      <button
        type="button"
        onClick={() => window.dispatchEvent(new CustomEvent("tonlists:buyforme"))}
        className="btn btn-primary mt-4 px-5 py-2.5"
      >
        🔎 Request &quot;Buy For Me&quot;
      </button>
    </div>
  );
}
