"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Photo carousel (0026): a CSS scroll-snap strip — swipe with your
 * thumb (or trackpad), the counter follows the scroll position, and
 * the thumbnails still jump to any photo. Tap the strip to open the
 * fullscreen viewer (29 Dec): ‹ › arrows, counter, Esc / ✕ to close,
 * background scroll locked while it's up. Zero JS libraries; the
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
  const [open, setOpen] = useState(false);
  const stripRef = useRef<HTMLDivElement>(null);

  // Viewer keyboard controls + background scroll lock. Declared above
  // the empty-images early return so the hook order never shifts.
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
      else if (e.key === "ArrowRight") {
        setIndex((i) => Math.min(i + 1, images.length - 1));
      } else if (e.key === "ArrowLeft") {
        setIndex((i) => Math.max(i - 1, 0));
      }
    }
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, images.length]);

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

  // Close the viewer and re-align the strip with wherever the viewer
  // left off (the arrows move the index without scrolling the strip).
  function closeViewer() {
    setOpen(false);
    const el = stripRef.current;
    if (el && el.clientWidth > 0) {
      el.scrollTo({ left: safeIndex * el.clientWidth, behavior: "smooth" });
    }
  }

  // Backdrop / empty-area clicks close; the photo and buttons don't.
  function backdropClose(e: React.MouseEvent) {
    const t = e.target as HTMLElement;
    if (t === e.currentTarget || t.dataset.viewerBg === "1") closeViewer();
  }

  return (
    <div>
      <div className="relative overflow-hidden rounded-2xl border border-zinc-200 bg-zinc-100 shadow-sm">
        <div
          ref={stripRef}
          onScroll={onScroll}
          onClick={() => setOpen(true)}
          className="no-scrollbar flex aspect-[4/3] cursor-zoom-in snap-x snap-mandatory overflow-x-auto"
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
        <span className="pointer-events-none absolute bottom-3 left-3 rounded-full bg-zinc-900/70 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur">
          🔍 Tap to zoom
        </span>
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

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Photo viewer"
          className="fixed inset-0 z-50 flex flex-col bg-zinc-950/95"
          onClick={backdropClose}
        >
          <header
            onClick={backdropClose}
            className="flex items-center justify-between px-4 py-3"
          >
            <span className="text-sm font-semibold text-white">
              {safeIndex + 1} / {images.length}
            </span>
            <button
              type="button"
              onClick={closeViewer}
              aria-label="Close photo viewer"
              autoFocus
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-lg text-white hover:bg-white/20"
            >
              ✕
            </button>
          </header>
          <div
            data-viewer-bg="1"
            className="relative flex min-h-0 flex-1 items-center justify-center px-4 pb-6"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={images[safeIndex]}
              alt={`${alt} — photo ${safeIndex + 1} of ${images.length}`}
              className="max-h-full max-w-full rounded-lg object-contain"
              draggable={false}
            />
            {images.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => setIndex((i) => Math.max(i - 1, 0))}
                  disabled={safeIndex === 0}
                  aria-label="Previous photo"
                  className="absolute left-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-2xl text-white hover:bg-white/20 disabled:opacity-30"
                >
                  ‹
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setIndex((i) => Math.min(i + 1, images.length - 1))
                  }
                  disabled={safeIndex >= images.length - 1}
                  aria-label="Next photo"
                  className="absolute right-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-2xl text-white hover:bg-white/20 disabled:opacity-30"
                >
                  ›
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
