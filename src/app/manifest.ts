import type { MetadataRoute } from "next";

/**
 * PWA manifest (0025): makes Tonlists installable — "Add to Home
 * Screen" on Android/Chrome (with an install prompt) and the
 * Share → Add to Home Screen flow on iOS. Icons live in
 * /public/pwa (generated 192/512 + a maskable variant); the theme
 * colour matches emerald-600.
 *
 * Deliberately no service worker: installs don't need one (see the
 * Next.js PWA guide — a manifest over HTTPS is the requirement),
 * and an offline cache would fight Netlify's instant deploys.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Tonlists — Buy & Sell Near You",
    short_name: "Tonlists",
    description:
      "List anything, find everything. Free classifieds: post your ads in minutes and chat instantly with buyers and sellers near you.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#059669",
    icons: [
      {
        src: "/pwa/icon-192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/pwa/icon-512.png",
        sizes: "512x512",
        type: "image/png",
      },
      {
        src: "/pwa/maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
