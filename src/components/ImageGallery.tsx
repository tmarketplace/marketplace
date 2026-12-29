"use client";

import { useRef, useState } from "react";

/**
 * Photo carousel (0026): a CSS scroll-snap strip — swipe with your
 * thumb (or trackpad), the counter follows the scroll position, and
 * the thumbnails still jump to any photo. Zero JS libraries; the
 * cover photo loads eagerly, the rest lazily (low-data mode).
 */
export default function ImageGallery({
  images,
  alt,
}: {
  images: string[];
  alt: string;
}) {
  const [index, setIndex] = useState(0);
  const stripRef = useRef<HTMLDivElement>(null);

  if (images.length === 0) {
    return (
      <div className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-2xl border border-zinc-200 bg-zinc-100">
        <span className="text-6xl">🏷️</span>
      </div>
    );
  }

  const safeIndex = Math.min(index, images.length - 1);

  // Keep the counter in step with a swipe (one setState per photo, no loops).
  function onScroll() {
    const el = stripRef.current;
    if (!el || el.clientWidth === 0) return;
    const i = Math.round(el.scrollLeft / el.clientWidth);
    if (i !== index && i >= 0 && i < images.length) setIndex(i);
  }

  function goTo(i: number) {
    const el = stripRef.current;
    if (!el) return;
    el.scrollTo({ left: i * el.clientWidth, behavior: "smooth" });
    setIndex(i);
  }

  return (
    <div>
      <div className="relative overflow-hidden rounded-2xl border border-zinc-200 bg-zinc-100 shadow-sm">
        <div
          ref={stripRef}
          onScroll={onScroll}
          className="no-scrollbar flex aspect-[4/3] snap-x snap-mandatory overflow-x-auto"
        >
          {images.map((src, i) => (
            <div key={i} className="w-full shrink-0 snap-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={src}
                alt={`${alt} — photo ${i + 1} of ${images.length}`}
                className="h-full w-full object-cover"
                loading={i === 0 ? "eager" : "lazy"}
                decoding="async"
                draggable={false}
              />
            </div>
          ))}
        </div>
        {images.length > 1 && (
          <span className="pointer-events-none absolute bottom-3 right-3 rounded-full bg-zinc-900/70 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur">
            {safeIndex + 1} / {images.length}
          </span>
        )}
      </div>

      {images.length > 1 && (
        <ul className="no-scrollbar mt-3 flex gap-2 overflow-x-auto pb-1">
          {images.map((src, i) => (
            <li key={i} className="shrink-0">
              <button
                type="button"
                onClick={() => goTo(i)}
                aria-label={`Show photo ${i + 1}`}
                aria-current={i === safeIndex ? "true" : undefined}
                className={`block overflow-hidden rounded-xl border-2 transition ${
                  i === safeIndex
                    ? "border-emerald-600"
                    : "border-transparent opacity-70 hover:opacity-100"
                }`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={src}
                  alt=""
                  className="h-20 w-20 object-cover"
                  loading="lazy"
                />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
