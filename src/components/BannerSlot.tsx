"use client";

// Live banner slot (0018): the newest live banner for one placement.
// RLS already restricts public reads to active, in-window banners — the
// client still filters the window and the category match, picks the
// newest, and renders nothing when there's no banner (including on a
// pre-RUN-11 database where the banners table doesn't exist yet, which
// just reads as an error we ignore).
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

type Row = {
  id: string;
  image_path: string;
  link_url: string | null;
  category: string | null;
  start_at: string;
  end_at: string | null;
};

export default function BannerSlot({
  placement,
  category,
}: {
  placement: "homepage" | "category";
  /** Current category filter on /listings — narrows category banners. */
  category?: string | null;
}) {
  const [banner, setBanner] = useState<Row | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from("banners")
        .select("id, image_path, link_url, category, start_at, end_at")
        .eq("placement", placement)
        .eq("status", "active")
        .order("start_at", { ascending: false })
        .limit(20);
      if (cancelled || error || !data) return; // table missing → no banner
      const now = Date.now();
      const live = data.filter((b) => {
        if (new Date(b.start_at).getTime() > now) return false;
        if (b.end_at && new Date(b.end_at).getTime() < now) return false;
        // A banner pinned to a category only shows on that category's page.
        if (b.category && b.category !== category) return false;
        return true;
      });
      if (live[0]) setBanner(live[0]);
    })();
    return () => {
      cancelled = true;
    };
  }, [placement, category]);

  if (!banner) return null;

  const src = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/banners/${banner.image_path}`;
  const img = (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt="Advertisement"
      loading="lazy"
      className="max-h-64 w-full rounded-xl border border-zinc-200 bg-white object-cover object-center"
    />
  );

  return (
    <div>
      {banner.link_url ? (
        <a
          href={banner.link_url}
          target="_blank"
          rel="sponsored noopener"
          className="block"
        >
          {img}
        </a>
      ) : (
        img
      )}
    </div>
  );
}
