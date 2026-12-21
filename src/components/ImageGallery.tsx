"use client";

import { useState } from "react";

/** Main photo + clickable thumbnails (hidden when the ad has one photo). */
export default function ImageGallery({
  images,
  alt,
}: {
  images: string[];
  alt: string;
}) {
  const [index, setIndex] = useState(0);

  if (images.length === 0) {
    return (
      <div className="aspect-[4/3] flex items-center justify-center overflow-hidden rounded-xl border border-zinc-200 bg-zinc-100">
        <span className="text-6xl">🏷️</span>
      </div>
    );
  }

  const safeIndex = Math.min(index, images.length - 1);

  return (
    <div>
      <div className="aspect-[4/3] overflow-hidden rounded-xl border border-zinc-200 bg-zinc-100">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={images[safeIndex]}
          alt={`${alt} — photo ${safeIndex + 1} of ${images.length}`}
          className="h-full w-full object-cover"
        />
      </div>

      {images.length > 1 && (
        <ul className="mt-2 flex gap-2 overflow-x-auto pb-1">
          {images.map((src, i) => (
            <li key={i} className="shrink-0">
              <button
                type="button"
                onClick={() => setIndex(i)}
                aria-label={`Show photo ${i + 1}`}
                className={`block overflow-hidden rounded-lg border-2 transition ${
                  i === safeIndex
                    ? "border-emerald-600"
                    : "border-transparent opacity-70 hover:opacity-100"
                }`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={src}
                  alt=""
                  className="h-16 w-16 object-cover"
                  loading="lazy"
                />
              </button>
            </li>
          ))}
        </ul>
      )}
      {images.length > 1 && (
        <p className="mt-1 text-xs text-zinc-400">
          {safeIndex + 1} / {images.length} photos
        </p>
      )}
    </div>
  );
}
