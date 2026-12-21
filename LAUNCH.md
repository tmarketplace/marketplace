# 🚀 Tonlists Launch Plan

**Live at:** https://tonlists.netlify.app
**Stack:** Next.js + Supabase (free) + Netlify (free) — total running cost: £0

---

## 1. Google Search Console (get found on Google)

Do this from **Tony's Google account** — it needs you, no code involved:

1. Go to https://search.google.com/search-console → **Add property**
2. Choose **URL prefix** → paste `https://tonlists.netlify.app` → Continue
3. Verification method → pick **HTML tag** → copy the tag (looks like
   `<meta name="google-site-content" content="XXXXX">`)
4. Send that tag to the assistant → it gets added to the site and deployed
5. Back in Search Console → **Verify** → then **Sitemaps** (left menu) →
   enter `sitemap.xml` → **Submit**

Google typically indexes a new site within 1–4 weeks.

## 2. Buy the domain (when ready — ~£10/year)

1. Buy **tonlists.com** at Porkbun or Namecheap (check it's still free first!)
2. In Netlify: Site settings → Domain management → Add custom domain
3. Point the registrar's nameservers to Netlify (the UI shows exactly what to type)
4. Free SSL is issued automatically.

The free `tonlists.netlify.app` keeps working until then.

## 3. Get your first real users (the important part)

**Nigeria-focused, zero budget:**

| Channel | How |
|---|---|
| **WhatsApp** | Status + broadcast to everyone you know: "I launched a free classifieds site — post anything, sell fast" |
| **Facebook groups** | Join buy/sell groups (search "buy and sell Lagos") — share the link where allowed, don't spam |
| **X (Twitter)** | Post a thread: why you built it, screenshot the site, pin it. Reply to people asking to sell things |
| **Instagram/TikTok** | 15-second screen recording: "post an ad in 30 seconds" |
| **Nairaland** | Their "Business" section — read the rules first, post once, properly |
| **University groups** | Students buy/sell constantly (phones, furniture, books) |

**Message that works:** *"Free classifieds, no fees. Tonlists — list anything,
find everything. Post your ad in under a minute: tonlists.netlify.app"*

## 4. Growth loop (after first users)

- Every ad posted = someone who will come back
- Ask posters to share their ad link (each share = new users)
- Reply fast to reports — trust is what beats Jiji
- Add location deep-links and price guides for popular categories

## 5. Housekeeping

- **Seed ads** (14 demo ads) are owned by `tonlists.seed@mailinator.com` /
  `TonlistsSeed2026!` — log in → "My ads" → delete them as real ads replace them
- **Reports** are reviewed in Supabase → Table Editor → `reports`
- **Automated tests:** `node scripts/test-chat.mjs`, `node scripts/test-report.mjs`
- **Deploy:** `netlify.cmd deploy --prod` (stop `npm run dev` first)
- **Email confirmation** in Supabase Auth is OFF for fast signup — turn it on
  in the dashboard once you have real users fighting spam
