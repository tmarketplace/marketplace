import type { MetadataRoute } from "next";

const BASE = "https://marketplace-806.netlify.app";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        // Private pages — no point indexing login walls and inboxes
        disallow: ["/chat", "/my-ads", "/login", "/signup"],
      },
    ],
    sitemap: `${BASE}/sitemap.xml`,
  };
}
