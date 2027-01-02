# 🚀 Tonlists Launch Plan

**Live at:** https://tonlists.netlify.app
**Stack:** Next.js + Supabase (free) + Netlify (free) — total running cost: £0

---

## 0. 📍 Where we are — RESUME HERE

> **Latest (29 Dec): 6-PART LISTING/TRUST BATCH — Phase 1 + Phase 2
> done, Phases 3–5 next.** Phase 1: **RUN-23…RUN-26 written +
> parse-checked on the Desktop, AWAITING TONY to run them in Supabase,
> in order** — RUN-23 spec fields (12: phones/electronics/music), RUN-24
> `listings.price_type` + `profiles.is_official_store` (Tony's account
> flagged), RUN-25 **Music & Studio Gear** category + homepage order +
> `subcategories` table with 46 seeds + `listings.subcategory`, RUN-26
> `buy_for_me_requests`. Phase 2 is on the draft (**deploy
> `6b34b397`, commit `7124a45`**): model-aware market price —
> "💰 Market price for this model" via new `sameModel()` /
> `computeModelPriceStats()` in `src/lib/listings.ts` (title-token
> containment with trim-word guards so iPhone 5s never mixes with 13
> Pro Max, accessories excluded, nationwide, sale ads only, line hidden
> below **3** matches; the old state-wide category line is gone), spec
> pills right under the price, 💬 Negotiable / 🔒 Fixed price pill
> beside the price, ✅ Tonlists Direct badge + "Verified & Fulfilled by
> Tonlists" note (ad page, cards via `attachSellers`, seller profile —
> each with a pre-RUN-24 fallback), Description + Specifications moved
> under the picture on desktop (`contents md:block` + `order`, mobile
> flow unchanged), Report parked directly under Safety tips, breadcrumb
> gains the subcategory. **Phases 3–5 (Phase 3 deploy `6b34bac7`
> commit `5e15115`; Phases 4+5 deploy `6b34c226` commit `310c177`):**
> both forms gained the Subcategory dropdown (required on /post when
> the category has rows, optional "None" on the edit form) and the 💬
> Negotiable / 🔒 Fixed price selector (preselected Negotiable, hidden
> for swaps) riding the resume draft; /listings gained the subcategory
> pill row (`?category=&sub=`, removable chip, both filter forms keep
> it, pre-RUN-25 retry drops only the sub filter); 🔎 Buy For Me sits
> in the desktop nav + mobile menu → modal → best-effort insert into
> `buy_for_me_requests` (anon allowed by RUN-26) → always opens
> `wa.me/2348074444607` with the details; 🎧 icon for Music & Studio
> Gear; ViewTracker now dedupes by sessionStorage (one view per
> session per ad); the ShowContact reveal fires the `kind:"click"`
> lead beacon; My ads shows "👁️ N views · 📞 N leads". Markers
> verified on the final deploy: `Buy For Me` in the HTML,
> `buy_for_me_requests` + `tonlists.track.` chunks, `Price type` in
> the /post chunk, `order-3 md:mt-8` on ad pages; /listings still 200
> with no error box pre-RUN-25. **THE WHOLE 6-PART BATCH IS ON DRAFT
> `6b34c226` (alias verified) — ALL 5 PHASES DONE.** Gates each phase:
> tsc 0 · build green · eslint 8 · suite **473/473**.
> **30 Dec — RUN-23…26 applied by Tony** (12 attr seeds · price_type +
> is_official_store · 9 categories w/ M&SG@3 + 46 subs · buy_for_me
> table) **and review round 1** on draft `6b34e05b` (commit `9c30229`):
> one Specs block (the pills) above the Description with the duplicate
> Specifications table removed, DOM-order layout so the buy actions sit
> right under the picture, Brand pill links to `/listings?q=…` (tap
> Apple → all Apple ads), report link contrast up (it was already under
> Safety tips — hidden on your own ads by design). Data fixes applied
> directly: iPhone 18 Brand "Iphone"→"Apple", M&SG's second Condition
> attribute dropped (site-wide Condition is the only one), 3 junk ads
> deleted (mkj / walking tlaking / "Your number one smartphone").
> Suite now **472/472, 0 failed** — 473 minus the Bauchi deep-link
> check, which retired with "walking tlaking" (Bauchi's only ad).
> **30 Dec — review round 2 (deploy `6b34f2a2`, commit `4149bdd`):**
> Buy For Me modal portalled to `document.body` — the header's
> `backdrop-blur` is a containing block for `position:fixed`, which
> squashed the dialog into the ~64px header strip (Tony: "some can not
> be seen"). Marker: `createPortal` + `Buy For Me` in chunk
> `29qg7dt3qiwp7.js`. Badge rule audited site-wide and CONFIRMED
> already correct — `✓ Verified` ⇔ `verified`, `✅ Tonlists Direct` +
> "Verified & Fulfilled by Tonlists" ⇔ `is_official_store`, at every
> site (ListingCard / ad page / seller profile / following / admin):
> git history shows the chip was keyed on `is_official_store` from its
> first commit, the admin verify RPC only sets `verified`, only Bayo
> (correctly both) is `is_official_store=true`; live checks on this
> deploy — verified-only profile `fb1af40a` shows only ✓ Verified,
> demo-seller cards show no badges at all. Gates: tsc 0 · build green
> · eslint 8 · suite **472/472, 0 failed**.
> **30 Dec — round 2b: official-store flag corrected (data only, no
> deploy).** RUN-24 had flagged `1130464e` ("Bayo", by@gmail.com) as
> the official store — wrong account. Now `is_official_store=true` on
> `6cd4f364` (tony@gmail.com, "Tony" — the super-admin store) and
> `false` on Bayo (he keeps `verified=true` → ✓ Verified only). Live
> checks: Bayo's 3 ads + profile lost the Direct chip and note; Tony's
> iPhone 14 Pro Max ad and profile show them. `verified=true` on the
> store account is trigger-protected (`has_permission` is
> auth.uid()-based, service role can't pass it) — pending Tony's one
> click: Admin → Users → Verify account (or a trigger-bypass SQL run).
> Data only — suite untouched at 472/472.
> **30 Dec — BROWSE BATCH (4 items) on draft `6b35162b`, commit
> `be53796`, alias verified.** (1) the subcategory pill row now renders
> for any selected category including zero-row ones — `All Real Estate`
> is live; (2) Filters panel gained "Seller trust" checkboxes below
> Deal type (`?direct=1&verified=1`) — two-step profiles-id →
> `user_id IN (…)` since there's no FK, a dummy uuid keeps
> count/pagination exact on zero matches, a pre-RUN-24 column error
> drops just that half of the filter, hidden inputs + `buildHref`
> preserve both params across the search bar, pills and chips;
> (3) Buy For Me callout with Tony's exact copy at the bottom of the
> grid AND in the 0-results state, opening the Header modal via a
> `tonlists:buyforme` window event (one listener added — still exactly
> one modal); (4) `SaveHeart` on every card for logged-in users —
> shared saved-ids cache (1 query per page), optimistic toggle with
> rollback, logged-out heart → /signup; the card wrapper now carries
> group/translate so the heart is a sibling of the card link. Live
> markers: `All <!-- -->Real Estate` pill, `Seller trust` ×2, callout
> headline, `Sign up to save ads` hearts, dispatch + listener in the
> chunks. Gates: tsc 0 · build green · eslint 8 · suite **472/472**.
> **30 Dec — BLUE MARK (Facebook-style) on draft `6b357d88`, commit
> `0026b29`, alias verified — RUN-27 APPLIED by Tony 30 Dec
> ("Success. No rows returned"), parse-checked before delivery (full
> parse + all 3 PL/pgSQL bodies OK).** Third badge, separate from
> ✓ Verified and ✅ Tonlists Direct: `profiles.blue_verified`, solid
> blue circle + white
> check next to the name on profile / ad page / Following / Admin
> Users (names only — cards and filters untouched). Guarded by the
> extended `protect_profile_verification` trigger (users.verify only —
> nobody can self-grant, app or SQL editor), new audited RPC
> `admin_set_blue_verified` (`user.blue_verify`/`user.blue_revoke`)
> behind a new "Grant blue" / "Remove blue mark" button on Admin →
> Users, `admin_list_users` returns the flag, every read has a
> pre-RUN-27 column fallback (live-checked: seller/ad/listings 200
> with no error box, admin chunk carries the RPC marker), and the SQL
> pre-granted Tony's own account — live-verified: his profile renders
> Tony + blue ✓ + Verified + Direct. The 8 blue checks in
> test-user-admin are live and passing: full suite fresh **480/480,
> 0 failed** (30 Dec). Code gates on the deploy: tsc 0 · build green
> · eslint 8. **Also 30 Dec: Tony's Verify click
> landed — the store account now shows BOTH badges (live-verified).**
>
> **30 Dec — ACCOUNT DELETION (scammer cleanup) on draft `6b35a2b5`,
> commit `c9335b9`, alias verified — RUN-28 APPLIED by Tony 30 Dec
> ("Success. No rows returned"), parse-checked before delivery (full
> parse + PL/pgSQL body OK).** New red **Delete** button on Admin →
> Users behind a new
> `users.delete` permission granted to NO role — owner-only today,
> promotable to administrators later with one line of SQL, no deploy.
> `admin_delete_user` RPC: refuses self-delete and owner accounts,
> writes a surviving `user.delete` audit row (email + name snapshot)
> first, then `delete from auth.users` cascades profile, ads, photos,
> chats, follows, saves, reviews, entitlements, boosts, moderation and
> payments in one transaction; reports against the account stay on
> file (`reported_user_id` → set null) so scam evidence is never lost.
> Every FK in the cascade chain verified to carry an `on delete` rule
> across all migrations — nothing can block the delete. Button hidden
> until the permission row exists (graceful pre-SQL), blunt confirm
> copy, RUN-28 hint if the RPC is ever missing. The 8 deletion checks
> are live and passing — full suite fresh **488/488, 0 failed**
> (30 Dec). Live-verified: admin chunk carries the RPC + hint +
> confirm markers, seller/listings 200. Gates on the deploy: tsc 0 ·
> build green · eslint 8.
>
> **31 Dec — USERS PAGE: junk purge + real search on draft
> `6b364dda`, commit `32abe32`, alias verified — RUN-29 APPLIED by
> Tony 31 Dec ("Success. No rows returned"); verified: exactly
> **5 accounts remain** (tony/by/js/ky @gmail.com + the seed) — all
> 576 junk rows gone.** Diagnosis of Tony's report: Admin →
> Users showed 500 rows because **576 leftover @mailinator.com test
> accounts** buried the 4 real ones (tony/by/js/ky @gmail.com) — the
> page fetched only the newest 500 and filtered client-side, so the
> real accounts were unfindable (emails were never wrong, just below
> the 500-row window). Fixes: (1) the search box now passes `p_search`
> so the RPC searches **every** account (300ms debounce, client
> filter kept for snappy typing; Refresh button fixed to not pass the
> click event as a search string); (2) five test files (admin-ads,
> chat, dupes, moderation, report) cleaned up their data but never
> deleted their accounts — ~11 junk accounts leaked per suite run; all
> five now delete them like the other 16 files already did — leak
> verified: a full suite run afterwards added **0 accounts**; (3)
> RUN-29 (parse-checked) purges the 576 existing junk accounts plus
> their audit-log rows, keeping `tonlists.seed@mailinator.com` (demo
> content) and the 4 real accounts — expect **5 accounts** after it
> runs. Gates: tsc 0 · build green · eslint 8 · suite **488/488**.
>
> **31 Dec — FASHION: Kids + Baby subcategories — RUN-30 APPLIED by
> Tony 31 Dec (data only, no deploy; draft unchanged `6b364dda`).**
> Tony's Jiji comparison: our Fashion section had no Kids and no
> Baby. Added `Kids' Clothing` (position 3) and `Baby Clothing`
> (position 4) right after Women's Clothing via RUN-30 (parse-checked,
> one-time guarded shift so existing chips move to 5-8, idempotent).
> Verified: DB order exactly as planned; the anon REST call — the
> exact request every visitor's browser makes — returns all 8 rows →
> browse chips and the post-form dropdown pick them up automatically
> (RUN-25 machinery is data-driven: **no build, no deploy, credits
> untouched**). No code changed: suite fresh **488/488**, account
> count still **5** after the full run (no leaks).
> Remaining: Tony reviews → ONE `--prod` on 20 Jan.
>
> **31 Dec — THREE-LEVEL TREE: Fashion › Kids › Backpacks & Bags /
> Boys / Girls / Unisex Kids — RUN-31 APPLIED by Tony 31 Dec (commit
> `f9e882d`, draft deploy `6b36bb76`, alias verified).** Level-2 rows
> renamed to the plain Jiji names (`Kids' Clothing` → `Kids`,
> `Baby Clothing` → `Baby`, tagged ads follow along), `parent` column
> on `subcategories` (null = level 2) + `sub_subcategory` on `listings`
> (an ad stores BOTH levels, so a level-2 chip still catches every
> child), the four children seeded under Kids — Baby stays a leaf,
> extendable later with the same insert. Code: `fetchSubcategories(
> category, parent?)` degrades pre-RUN-31 (missing column → level-2
> retries unfiltered, level-3 reports "no children"); /post gets a
> required third dropdown (draft, preview crumb, both validators, and
> the insert strips only `sub_subcategory` on a missing-column error so
> photos/condition/deal type survive); edit gets an optional third
> dropdown; browse gets the third pill row + `sub2` URL param +
> `eq(sub_subcategory)` filter on the RUN-25 degradation ladder +
> an active-filter chip whose level-2 clear kills its level-3 pick;
> ad breadcrumb is now `Fashion › Kids › Boys`. Verified live on the
> draft: third row in the served HTML with `sub2` hrefs, filter URL
> 200, anon REST returns the renamed 8 level-2 + 4 children rows,
> `sub_subcategory` marker in the /post chunk. Gates: tsc 0 · build
> green · eslint 8 · suite **492/492** (4 new skip-guarded checks in
> test-catalog activated by RUN-31). Remaining: Tony reviews → ONE
> `--prod` on 20 Jan.
>
> **31 Dec — FASHION spec fields: Type / Gender / Brand / Color /
> Material / Closure / Size — RUN-32 APPLIED by Tony 31 Dec (commit
> `ac7453e`, data only, no deploy, credits untouched).** Fashion had
> ZERO spec fields (only Phones/Electronics/Music had any). RUN-32
> seeds 8, all optional + idempotent: **Type** dropdown of 20 options
> (Ankara / Traditional Wear, T-Shirt, Shirt & Blouse, Dress & Gown,
> Jeans, Trouser, Skirt, … Footwear, Bag, Watch, Beauty & Fragrance,
> Other) plus a free-text **Type details** twin for specifics the
> list misses (Tony asked for both), **Gender** (Male/Female/Unisex/
> Boys/Girls/Baby), **Brand** text, **Color** 16-option dropdown,
> **Material** 12, **Closure** 10, **Size** free text (S–XXL, EU shoe
> sizes, "One size" all fit one field). Pure RUN-22 machinery — post
> form, edit form, ad-page Specifications table + Google JSON-LD pick
> the rows up instantly, no code, no build; later edits via Admin →
> Categories & locations → Attributes. Verified: anon REST returns all
> 8 rows in position order with the right kinds; 3 new skip-guarded
> checks in test-attributes activated. Gates: suite fresh
> **495/495** (492 pre-SQL, +3). Remaining: Tony reviews → ONE
> `--prod` on 20 Jan.
>
> **1 Jan — PHOTO WATERMARK + CARS & VEHICLES spec fields — RUN-33
> APPLIED by Tony 1 Jan (commits `436bde4` + `66cc344`, draft deploy
> `6b37a87c`, alias verified).** Batch A: `/post` and the edit form
> now stamp ONE centred Jiji-style badge — **"Posted on Tonlists"
> with the seller's name under it** (white fill + dark outline so it
> reads on light and dark photos, auto-shrunk to fit 85% of the
> width, name truncated at 40 chars, one line when the profile has
> no name) — replacing the repeating diagonal Tonlists pattern. Name
> comes from `profiles.full_name`, fetched alongside the contact
> phone on both forms, falling back to auth `user_metadata.name`.
> Root-cause fix for "the trademark is no more" — **2nd pass, 1 Jan**:
> Tony's photos carried NO badge at all (confirmed by downloading the
> stored bytes and looking at them), so the first theory was wrong. The
> ImageBitmap decode rasterised to nothing on his device, the
> blank-canvas guard added 29 Dec rejected the upload and returned the
> original file — a real photo, no watermark — and the old 2x2 probe
> proved nothing about a full-size canvas, so it could not tell a dead
> rasterise from a getImageData that lies. `watermarkImage` now decodes
> via `paintPhoto()`: ImageBitmap first, then a plain `<img>` (an
> entirely different decoder), with a known-colour probe painted first
> and covered by the photo so `canvasIsBlank` is only trusted at THIS
> canvas size; `willReadFrequently` matches `imageHash`. Zero-size
> bitmaps and dead rasterises fall through instead of silently
> unmarking the photo, and when both decoders fail the source bytes go
> through untouched — a photo with no watermark beats a blank one.
> Commit `c6846f9`, draft deploy `6b37f625`, marker
> "Photo could not be decoded." verified in the served chunks. Only
> NEW uploads are affected (photos already in storage untouched) and
> both forms' copy now says so. Batch B: **Cars &
> Vehicles** gains 7 optional fields — Make (185 worldwide makes,
> full Chinese roster + truck/bus/motorcycle), Model (1350 entries
> keyed per make, every list ends "Other"), Year of Manufacture
> 2027→1970, Transmission (Automatic/Manual/CVT/Dual-Clutch), Color
> 16, Interior Color 11, Registered Car Yes/No — on two new nullable
> columns, `depends_on` + `options_map`, so Model renders disabled
> with "Choose Make first…" until Make is picked and changing Make
> drops any model the new make lacks (the edit form reads the saved
> ad's values too, so an existing car keeps its Model until Make
> actually changes). Pre-RUN-33 readers `select *` and never see the
> columns; Admin → Attributes marks Model's options as SQL-managed.
> Verified: anon REST returns all 7 rows in position order with Model
> keyed to all 185 makes, Fashion untouched at 8; draft markers
> `Posted on Tonlists`, `options_map`, `depends_on`, the lock hint
> and the admin "RUN-33" note all present in served chunks, old
> "watermarked with" copy gone, 5 pages 200. Gates: tsc 0 · build
> green · eslint 8 · suite fresh **498/498** (495 pre-SQL, +3
> activated by RUN-33) — re-verified **498/498** after the 2nd-pass
> watermark fix. **Ops note for any future suite run:** the project
> hostname resolves to two Cloudflare IPs, and `104.18.38.10`
> completes TCP but never TLS from this machine — so whenever the
> resolver hands it out first, every fetch dies with
> `UND_ERR_CONNECT_TIMEOUT` and random test files crash mid-run even
> though Supabase reports all systems operational. Workaround used for
> the clean run: `NODE_OPTIONS=--require pin-supabase-ip.cjs`
> (`Temp\opencode`, local only, changes no test and no assertion)
> pins that one hostname to the healthy `172.64.149.246` — proven by
> pinning the bad IP (0/10 fetches) against the good one (10/10).
> Watermark confirmed working by Tony ("perfect it work now") → ONE
> `--prod` on 20 Jan.
>
> **1 Jan — FREE PRICE, Craigslist-style (draft `6b38365c`, commit
> `df879b2`).** Any sale ad priced ₦0 already passed validation and
> `listings_price_check`, but rendered as "₦0" everywhere. Now
> `formatPrice(0)` → **"Free"** in one place, fixing cards, My ads,
> chat, the ad page, both admin tables, both post/edit previews and
> the SEO title. New `formatNaira()` keeps the Min/Max browse chips
> numeric (a Min-0 filter must not read "Min Free");
> `computePriceStats` now excludes 0 so one giveaway cannot drag the
> price guide to "Free – ₦850,000" (an all-free category returns
> null → guide hides — correct, there is no market price to quote);
> this covers both the category guide and the same-model market line.
> **🎁 Free** button on /post + the edit form (sale ads only) writes
> 0, the live preview flips to "Free" and a green line confirms it;
> Price type (Negotiable/Fixed) hides while price is 0 or empty and
> returns the moment a number is typed; no "Free /year" or "/yr"
> suffix anywhere and the pill is hidden on free ad pages. Bug fixed
> en route: clearing the price field on the edit form used to save ₦0
> and silently turn a paid ad into a free one — empty is now
> rejected ("use 🎁 Free for a giveaway"). No SQL, no migration and
> no new test files (the schema already allowed price 0; `scripts/`
> never imports `src/lib/`, so nothing in the suite can observe it).
> Gates: tsc 0 · build green · eslint 8 · suite fresh **498/498**
> (404 + 94). Draft markers: `This ad will show as`, `en-NG`,
> `Photo could not be decoded.`, `options_map`, `depends_on` — 15/15
> checks, 6 pages 200.
>
> **1 Jan — NO "MAKE AN OFFER" ON FREE ADS (draft `6b384e5b`, commit
> `1301cad`).** A Free ad still invited haggling in three places,
> right beside the new Free price. The ad page's dark **🤝 Make an
> offer** button now hides when `freeAd` — both the desktop rail and
> the mobile sticky bar, where "Free" sat a few pixels above the
> button. Chat keeps `grow`, so the row keeps its width. The chat
> quick-message chips became price-aware (`chatQuickMessages(price)` /
> `popupQuickMessages(price)` in `src/lib/quick-messages.ts`): a free
> ad shows **"Is this still available?" + "Can I come and see it?"**
> instead of "Is the price fixed?", "Make an offer" or "What's your
> lowest price?" — two chips rather than one so the bar does not look
> broken, and both strings already shipped. Only exactly 0 changes:
> paid ads keep all 3/5, swaps keep theirs (cash-to-sweeten-a-swap is
> legitimate), and an unknown price while the listing loads keeps the
> full set so chips never flicker. `CHAT_QUICK_MESSAGES` /
> `POPUP_QUICK_MESSAGES` are no longer exported, so nothing can hand a
> free ad the price-question chips by accident. No SQL, no migration,
> no new test files. Gates: tsc 0 · build green · eslint 8 · suite
> **498/498** (404 + 94); regression markers 15/15, 6 pages 200.
> **Review note:** this one has no chunk marker (the strings already
> ship and the logic minifies away) and `shopperOnly` hides the offer
> button from guests and from the owner — so it needs a logged-in
> click-through, with an account that did NOT post the ad being
> viewed. **The DB has 0 active free ads**, so Tony posting one (via
> the new 🎁 Free button) tests both features at once: the form
> button, then the ad page showing only Chat with 2 chips — against a
> paid ad, which must still show 🤝 Make an offer with 3/5 chips.
>
> **2 Jan — MOBILE BOTTOM NAV + PRICING PAGE SWITCH — RUN-34 written +
> parse-checked, then APPLIED BY TONY (2 Jan; `pricing_page_public`
> confirmed present and `false`).** On draft **deploy
> `6b38a0e4bd822420dc319853`** (alias `tonlists-4fix`), markers verified
> live: `/pricing` answers **200** where the previous alias answered
> 307 — proof the proxy removal shipped — `/post` still serves the
> `Make cover` + `restored your unfinished post` chunk, `/` and
> `/listings` carry `pb-bottom-nav` with **zero** `href="/pricing"` and
> zero "Advertise on Tonlists", and the ad-detail shell carries
> `pb-safe-bar`. Both switch states were exercised end-to-end against a
> local `next start` before the deploy: OFF → `/pricing` serves the
> homepage and the links stay absent; ON (`pricing_page_public=true`,
> flipped back to `false` afterwards) → `/pricing` renders `All prices
> are in Naira` + `Featured Ads` and `/` gains `href="/pricing"` ×2
> after JS. Batch A: phones
> get a fixed 5-tab bar — **Home · Browse · Sell · Messages · Saved** —
> so browsing is always one tap away; Profile moved into the header's
> menu as **👤 My profile → /seller/{id}** (there is no `/profile`
> route). `src/components/BottomNav.tsx` is `fixed inset-x-0 bottom-0
> z-30`, `sm:hidden` (from 640px up the header nav does the job), active
> tab emerald, existing `UnreadBadge` on Messages. Only the *active*
> highlight reads the URL, so it sits behind `<Suspense>` with a neutral
> fallback — the tabs are in the static shell, no layout shift, and Next
> 16.5's instant-navigation validation passes. `<main>` gained
> `pb-bottom-nav`: `--bottom-nav-h` is `calc(4.5rem +
> env(safe-area-inset-bottom))` below 640px and `0px` above. The
> ad-detail page keeps its own bottom — `body:has(.pb-safe-bar)` hides
> the bar **and** zeroes the clearance, because that page's fixed
> Chat / Make-an-offer contact bar already owns the space and two fixed
> bars would stack. Chat's thread container moved from
> `h-[calc(100dvh-8.5rem)]` to `.thread-height`
> (`calc(100dvh - 8.5rem - var(--bottom-nav-h))` — identical on
> desktop). Batch B: **/pricing is hidden by default.** RUN-34 adds ONE
> column — `premium_settings.pricing_page_public boolean not null
> default false` — plus ONE new RPC `admin_set_pricing_page_public
> (p_public)`, guarded by `has_permission('settings.manage')` and
> audit-logged as `settings.pricing_page`. **No existing function,
> table, policy or column is touched**, so the suite cannot be affected
> by running it. The gate is server-side in `app/pricing/layout.tsx`
> (`connection()` + `redirect("/")`), plus `export const instant =
> false` — without it `next build` refuses to prerender a route that
> reads the database. **`src/proxy.ts` was written for this and then
> removed**: a proxy matcher would have given a true pre-render 307,
> but `@netlify/plugin-nextjs` could not bundle it from Windows
> (`Cannot find module './chunks/[turbopack]_runtime.js'`, from a
> doubled `file:///…/marketplace/C:/…` path in Netlify's edge CJS
> loader), which killed the draft deploy at "Edge Functions bundling".
> Without a proxy the flag is read in the streamed part of the
> response, so the status line is already 200 when the redirect is
> thrown — the redirect travels in the RSC payload instead, and the
> Next client carries it out (`RedirectBoundary`, plus the global
> unhandled-redirect listener in `app-router.js`). A true 307 would
> need proxy back or a route-handler `/pricing` that rewrites to a
> moved page; deferred, because /pricing is in no sitemap and nothing
> links to it.
> Links to /pricing are gone from the header (desktop + mobile), the
> footer and the homepage "Advertise on Tonlists" block;
> `GoProButton` returns null unless the seller is already Pro (a Pro
> seller keeps a **non-interactive** ⭐ badge — no renewal menu, because
> that would still be an in-app upgrade) and `FeatureButton` returns null
> unless the ad is already featured, which keeps its ⭐ Featured until
> chip — status, not advertising. Admin → Payments gains a **Public
> pricing page** switch (`settings.manage`) that reads the column
> directly (pre-RUN-34 it shows `SetupCard RUN-THIS-IN-SUPABASE-34.sql`)
> and pushes the new value to every open tab through
> `setPricingPublic()` with no reload. `default false` means the site
> behaves **identically with or without RUN-34**, so the SQL can run
> before or after the deploy — only the switch needs it. No new test
> files (`scripts/` never imports `src/lib/`). Gates: tsc 0 · build
> green · eslint 8 · suite **498/498** (404 + 94; the first batch-2
> attempt died on the known Cloudflare-IP flake and passed clean on
> re-run with the pin). Verified locally against `next start -p 3100`:
> `GET /pricing` answers 200 with `x-nextjs-postponed: 1` and the
> `NEXT_REDIRECT;replace;/;307` digest in the RSC payload, and
> **headless Chrome** (`--virtual-time-budget=10000 --dump-dom`) ends
> up on the homepage — `__next_error__` gone, all five bottom-nav tabs
> present, zero `href="/pricing"` and zero "Advertise on Tonlists"; the
> `/listings` HTML matches, and the ad-detail shell carries
> `pb-safe-bar` (so `body:has(.pb-safe-bar)` CSS-hides the bar there).
>
> **2 Jan - OFFICIAL-STORE BULK CSV UPLOADER (RUN-35 written, awaiting
> Tony's apply; draft deploy `6b38d549c4a426fda00dd81e`, alias
> `tonlists-4fix`, markers verified live).** My ads gains a **📥 Bulk Upload CSV** button rendered
> only when `profiles.is_official_store === true` (defensive retry if
> RUN-24's column is absent), so regular users never see it. The modal
> (`src/components/BulkUploadModal.tsx`, portalled to `document.body`
> because Header's `backdrop-blur` is a fixed containing block) offers
> a sample CSV download with the exact headers `title,price,category,
> subcategory,condition,price_type,state,city,description,image_urls`,
> a .csv dropzone, and a preview table (Title / Price ₦ / Category /
> City / Image count + per-row ready/issue chips) before publishing.
> Rules: `nairaToKobo()` strips ₦ and commas and stores integer kobo;
> `image_urls` pipe-separated full http(s) links go verbatim into
> `image_paths` (`listingImageUrl()` already passes through absolute
> URLs, so no watermark/storage upload and no CORS risk); `state,city`
> combine into the one `location` text column; `condition` maps to
> `brand_new`/`foreign_used`/`locally_used`; category and subcategory
> are validated against the live catalog because both are free text
> with no FK; property categories are rejected (they need the property
> form). Up to 200 rows per upload, only valid rows publish.
> **RUN-35** (`RUN-THIS-IN-SUPABASE-35.sql`, mirror
> `supabase/migrations/0031_official_store_bulk_publish.sql`) adds
> `bulk_publish_listings(jsonb)` (`security definer`) and a GUC-scoped
> exemption in `moderate_listing()` built on **0013_trust_moderation's
> current body** (not 0007's - an early draft used 0007 and broke trusted
> auto-publish; caught by `test-trust.mjs` and corrected before launch)
> (`current_setting('app.bulk_publish',
> true) = 'on'` **and** an owner `is_official_store` re-check), so rows
> land `status = 'active'` without weakening the anti-spam trigger for
> any normal insert/update. The RPC forces `user_id = auth.uid()`,
> checks the official-store flag, validates 1..200 rows, and sets
> `set local app.bulk_publish = 'on'` inside that transaction only.
> Posting fees are bypassed for official stores. Pre-RUN-35 the modal
> shows a friendly "needs one small database update" message. Gates:
> tsc 0, build green, eslint 8, suite **498/498** (no new test
> files). Local `next start -p 3100`: `/my-ads` chunk contains
> `Bulk Upload CSV`, `tonlists-bulk-upload-template.csv` and
> `bulk_publish_listings`.
>
> **5-item fix batch (deploy `6b345d11`, commit `a6da979`) — CONFIRMED
> by Tony ("wow it perfect now thank you").** All 3 Beat Jiji waves +
> the upload fix are already on the same draft. Tony approved a
> 3-wave Jiji-parity push (all before the
> 20 Jan promote, riding the same single `--prod`) plus four decisions:
> optional seller phone, public view counts, restyle the two existing
> boost tiers (no new VIP tier), full specs/attribute system per
> category. **Wave 1 (deploy `6b33f52b`):** cards lost the floating
> condition badge (condition/For Rent now sits beside the location on
> the meta line), got a 2-line description snippet, the Jiji-style
> trust line (`✓ Verified · Joined Dec 2026` / `N yrs on Tonlists` —
> new `attachSellers()` helper in `src/lib/sellers.ts`, wired into all
> 6 card feeds since `listings.user_id` has no FK to `profiles`),
> restyled boost badges (Featured = gold ◆ gradient, Top = distinct
> black ▲ — cards + detail, and the detail page gained the Top badge
> it was missing), a `Home › Category › title` breadcrumb, and a
> public **N views** count on ad pages (plain `listings.views_count`,
> no SQL needed). **Wave 2 (deploy `6b340848`, same draft):**
> market-price line under the price on every ad ("Market price in
> Lagos: ₦80,000 – ₦750,000 · median ₦250,000 across 3 ads" — shared
> `computePriceStats` with the /listings guide), the **full specs
> system → RUN-22** (2 tables + RLS + `admin_save/delete_attribute`
> RPCs; Admin > Categories & locations > Attributes; dynamic fields on
> the post + edit forms with required/number validation; ad-page
> Specifications table with Show more; JSON-LD `additionalProperty`),
> **Show contact → RUN-21** (`profiles.phone` — reveal + `tel:`
> call-back on the ad page, phone field on the post + edit forms,
> chat-only without it), seller block "N reviews →" linking to
> `#reviews` on the profile + member tenure, "📋 Post an ad like this →"
> (`/post?category=` prefill), and the owner-only "Mark unavailable"
> toggle on the ad page (reuses the sold state — every filter/banner
> already understands it). **RUN-21 + RUN-22 RAN 29 Dec** ("Success.
> No rows returned" both) → `test-attributes` **27/27 first-run** —
> suite **473/473 across 20 files**. Gate for both waves: tsc 0 ·
> build green · eslint 8 baseline · smoke 200s (market line, views,
> breadcrumb, price-guide bar confirmed, again after the RUNs).
> **Wave 3 (deploy `6b341f81`, commit `dd39f24`):** the typography/
> density/colour polish pass — h1 scale unified (extrabold +
> tracking-tight everywhere, `sm:text-3xl` on saved/following/edit),
> seller profile name raised to the 2xl page-title tier (its "Active
> ads" h1 to the text-xl section tier), h2 weight drift fixed
> (following/seller semibold → bold + tracking-tight;
> post/detail/pricing gained tracking-tight), section rhythm
> (my-ads/following sections → mt-8, listings pagination → mt-6), and
> Save / Follow / "Post your own ad" / edit Save+Cancel moved onto the
> shared `.btn` pill system with matching loading skeletons. Gate:
> tsc 0 · build green · eslint 8 · smoke 200s with the new markup
> verified on the draft (alias updated).
> **Upload fix (deploy `6b343c46`, commits `138beb8` + `3ad917f`):**
> Tony's first photo posts since the WebP step (RUN-19) came out fully
> transparent — his device decodes images to an empty canvas and the
> new WebP step compressed that emptiness. `canvasIsBlank()` now
> samples every canvas (hash → watermark → WebP) and falls back to the
> original file, so a broken decode can never ship a blank picture;
> the upload content-type also handles png now. Gates: tsc 0 · build
> green · eslint 8.
>
> **5-item batch (deploy `6b345d11`, commit `a6da979`):** A) no more
> stuck "Publishing…"/"Saving…" — `busyRef` re-entry guard, success
> paths clear busy + wipe the whole wizard BEFORE navigating (a
> bfcache/back restore can't resurrect a frozen form), `pageshow`
> recovers persisted restores, `beforeunload` warns mid-publish, and
> a failed publish keeps all content (post + edit pages). B) Free post
> **preselected** on the review step — Publish works on arrival, ⭐
> Feature stays one click away. C) **full resume draft** — every field
> AND the photo files autosave to IndexedDB (new `src/lib/postDraft.ts`,
> 7-day expiry, fails soft without storage), restored once behind a
> "Resume / Start over" banner, wiped on successful publish; a
> restored draft's spec values and phone survive the prefill effects.
> D) **"⭐ Make cover"** on every photo in the post wizard and the
> edit page (kept paths reorder, new photos pin to the front of
> `finalPaths`). E) **fullscreen photo viewer** on ad pages — tap the
> strip to zoom, ‹ › arrows, counter, Esc/✕, scroll lock, zero
> libraries (`ImageGallery.tsx`). Market-price question: answered,
> no change (it's computed from live ads). Client-only — no SQL,
> suite stays **473/473**. Gates: tsc 0 · build green · eslint 8 ·
> draft smoke 200s with both `/post` markers (`Make cover`,
> `restored your unfinished post`) and the viewer marker
> (`Tap to zoom`) verified on the alias.
>
> **DEPLOY RULE (learned the hard way 29 Dec):** draft deploys MUST
> run `netlify deploy --alias tonlists-4fix` — a plain `netlify
> deploy` leaves the alias on the old build (Tony retried on stale
> code once because of this). Verify aliases by fetching a page whose
> code actually changed (e.g. `/post` must serve a chunk with the
> LATEST marker — currently `Make cover` / `restored your unfinished
> post`; listing pages → `order-3 md:mt-8` / `Market price for this
> model`; earlier batches used `image/png`) — comparing the home page
> is a false green, home chunks are identical across builds.
>
> **NO-PROXY RULE (learned 2 Jan):** never add `src/proxy.ts` (or
> `src/middleware.ts`) — `@netlify/plugin-nextjs` cannot bundle the
> generated middleware from a Windows checkout (`Cannot find module
> './chunks/[turbopack]_runtime.js'`, from a doubled
> `file:///…/marketplace/C:/…` path in Netlify's edge CJS loader) and
> the deploy dies at "Edge Functions bundling" without ever publishing.
> The /pricing gate therefore lives in `app/pricing/layout.tsx`, which
> answers 200 + an RSC-payload redirect the Next client follows (see
> the 2 Jan batch).
> Remaining: Phases 3–5 of the 6-part batch → Tony's review → ONE
> `--prod` on 20 Jan. Suite fresh **473/473** (RUN-21 + RUN-22 RAN
> 29 Dec; RUN-23…RUN-26 pending Tony).

**Status: Phases A, B, D, E, Phase 1 (Admin Foundation), Phase 2
(Marketplace Administration), Phase 3 (Categories & Locations) AND the
Stage 7 redesign are LIVE. Phase 4's DATABASE is live too, and its new
admin UI is built, deployed as a FREE preview and approved by Tony
(26 Dec) — the only thing left for it is promoting to production on
20 Jan, because Netlify has paused production deploys (see ⚠️
below). The Promote 1 batch (A1 cities + A2 seller profiles + A3
location deep-links/price guide + A4 city filters + the new admin city
manager) is built, tested 222/222 and previewed — only A5 (Google
verification tag) remains, and Tony parked A5 + Phase C (emails) until
the final launch push (26 Dec). Promote 2 is NEARLY DONE: B1 (the
payments database, 0015) is LIVE in Supabase, 56/56 — B2 (Paystack
checkout routes + `/admin/payments`) is DONE — and C1–C4 (the four
product UIs) are BUILT and on a free draft: feature buttons +
featured-first ordering, the post-form money gate, Go Pro + Pro
badges, allowance usage. `RUN-THIS-IN-SUPABASE-9.sql` (0016) RAN 26
Dec and `test-featured` is **13/13**. 27 Dec: **manual bank transfer**
added as a second payment method (a `/pay/<reference>` hub showing
bank details + a Paystack button, an admin "Mark as received" list on
`/admin/payments`, a bank-details editor).
`RUN-THIS-IN-SUPABASE-10.sql` (0017) RAN 27 Dec ("Success. No rows
returned") and `test-premium` is **59/59**. Tony reviewed the C1–C4
draft 27 Dec ("perfect") and asked for the transfer option. Also 27
Dec: the post wizard now shows a green **"Free to post"** banner when
everything is ₦0 and makes the last step an **either/or pick — Post
for free** (default) or **⭐ Feature this ad** (picking free keeps the
promo available later from My ads; choosing feature runs the feature
checkout right after publishing — instant at ₦0, the `/pay` hub when
priced). The wizard **waits for an explicit pick** — nothing is
preselected, Publish stays disabled ("Choose how to publish") until
the owner chooses free or ⭐ — and only an explicit Publish click can
publish (Enter / implicit submission blocked; the button mirrors the
pick: "Publish ad — free" vs "Publish ad & ⭐ Feature — ₦1,000"). Tony
raised prices on `/admin/payments` 27 Dec (feature ₦1,000 · pro
₦2,000 · pack of 5 ₦5,000) and entered his bank details (UK ·
00998888 · Tonlists), so the paid path works end to end.
`test-premium`/`test-checkout` now stash & restore the live pricing
row instead of resetting it to zeros. Suite
**314/314**, tsc 0, build green, eslint 9 pre-existing.
Remaining: Tony reviews the draft → ONE `--prod` = Promote 2.**

**28 Dec — FOUR-PRODUCT UPGRADE (current batch, built + tested + on a
free draft):** the premium system now sells four products.
**1. Featured Ad ×3** — 7 / 14 / 30-day tiers, each its own price
(`featured_7_kobo`, `featured_14_kobo`, `featured_kobo` = the 30-day
tier, price unchanged); the ⭐ Feature button on My ads / listing pages
is now a boost picker (7/14/30 + Top Ad), the post wizard's ⭐ pick
still runs the 30-day tier. **2. Top Ad** — ranks above normal ads but
below Featured via the new `listings_top_rank` computed column; price
`top_ad_kobo`, duration `top_ad_days` (both admin-set); Top badge on
cards; ordering is now featured > top > normal on the homepage,
/listings and seller pages. **3. Pro Seller ×2** — Monthly
(`pro_kobo`, unchanged) + Annual (`pro_annual_kobo`, seeded at
monthly × 10); the Go Pro button is a plan picker with an
annual-savings hint. **4. Banner (admin-managed)** — buyer pays the
`banner_ad` purpose (a ₦0 order records the request without granting
anything), Tony uploads the creative from the new **`/admin/banners`**
(image → `banners` storage bucket, homepage/category placement, start /
end window, pause / resume / delete); `BannerSlot` shows live banners
under the homepage hero and above the /listings grid. Plus a public
**`/pricing`** page (linked from Header + Footer) showing the table —
ready-gated so pre-RUN-11 its new cards show "—" with disabled CTAs —
and the existing buy entry points (My ads, post wizard, Go Pro) are
kept. `/admin/payments` gained the new price fields (7-day, 14-day,
Top price + days, Pro annual, banner; gated the same way) and Top Ad
in the manual-grant form. **No schema renames** — everything is
additive (`featured_kobo` stays the 30-day tier, `pro_kobo` stays
monthly), so the site and the suite stay green both BEFORE and AFTER
RUN-11. Migration `0018_product_upgrade.sql` → `RUN-THIS-IN-SUPABASE-11.sql`
**RAN 28 Dec** — the first attempt failed on `raise exception case …`
(invalid PL/pgSQL); fixed in `05a6d0d`, validated with libpg-query
(full SQL parse + PL/pgSQL parse of all 7 functions) before re-running,
and safe to retry because the file is fully idempotent. Gate after
RUN-11: tsc 0, build green (37 routes), eslint 9 pre-existing, suite
**343/343** — the three new sections (test-premium §17b = 22 checks,
test-featured §5b = 4, test-checkout §5b = 3; +29 total) are live, plus
one test-checkout assertion fix (the initialize route answers
`status: "checkout"` with the `/pay` URL for priced orders, not
`pending`). Pre-review draft:
**https://6b31d363a5f6ebc15b220d9c--tonlists.netlify.app**

**28 Dec — PRICES SET + review round 1 (current draft):** Tony set
every new price on `/admin/payments`: Featured 7d **₦2,000** · 14d
**₦3,500** · 30d **₦7,000** (raised from ₦1,000) · Pro monthly
**₦2,000** · annual **₦20,000** · Top Ad **₦5,000** (`top_ad_days`
7) · Banner **₦10,000**. First review found two gaps, both fixed and
deployed to a free draft: **(1)** an existing Pro user's Go Pro entry
was a static badge (Tony's account was granted Pro on 27 Dec, so the
plan picker vanished) — the My ads badge is now clickable and opens
the same Monthly/Annual picker ("Extend Pro"; repeat purchases stack
from the current end date, never overlap); **(2)** the homepage had no
advertising entry — added an **"Advertise on Tonlists"** band under
the hero linking to `/pricing#advertising` (the pricing Banner section
got that anchor). Gate: tsc 0, build green (37 routes), eslint 9
pre-existing — UI-only batch, suite unchanged at **343/343**. Current
draft: **https://tonlists-4fix--tonlists.netlify.app**

**28 Dec — BANNER OWNERSHIP (review round 2, on the draft; RUN-12
PENDING):** a banner buyer could pay and then see nothing — the
creative lived only in `/admin/banners` with no link back to them.
`0019_banner_ownership.sql` adds `banners.buyer_id` +
`banners.payment_id` and an RLS policy letting the buyer read their
own row in ANY state. New on the draft: **"Your banner ads"** on
/My ads (thumbnail, placement, status pill — *Artwork being
prepared* / *Scheduled* / **Live · expires in N days** / *Ended* /
*Paused* — plus pending payments with a Complete payment link);
`/admin/banners` can link a **Buyer** + the **Payment fulfilled**
(auto-picks the buyer's newest unfulfilled order and drops the
reference into Notes); settled banner rows on `/admin/payments` gain
an **"Upload creative →"** shortcut landing on
`/admin/banners?payment=<id>` preselected. Additive + idempotent,
validated with libpg-query. **`RUN-THIS-IN-SUPABASE-12.sql` RAN 28
Dec** ("Success. No rows returned") — the dashboard now shows live
status + expiry. Gate: tsc 0, build green (37 routes), eslint 9,
test-premium **89/89** — §17c's 8 checks are LIVE (banner order +
payment success, creative uploaded with buyer + payment, buyer reads
their own paused banner, stranger/anon cannot, the payment stays
readable, live unowned banners stay public) — so the suite is now
**351/351** (was 343). Draft (same URL):
**https://tonlists-4fix--tonlists.netlify.app**
Remaining: Tony reviews the draft → ONE `--prod` on 20 Jan = Promote 1
+ Promote 2 + bank transfer + wizard promo + both four-product
batches, all at once.

**28 Dec — BANNER DASHBOARD FIXES (review round 3; RUN-13 RAN):**
Tony's review: the "Your banner ads" card never changed state — it
stayed on *Artwork being prepared* after he activated a banner, and
after Delete it still showed. Diagnosis against the live DB found
three real bugs: **(1)** the banners table was empty because uploads
were never linked to a buyer/payment (the dashboard can only show
what it can join); **(2)** Delete hard-deleted the row, destroying the
link so the card snapped back to "Artwork being prepared"; **(3)** an
admin's My ads showed *other people's* banner payments — the My ads
query forgot `user_id = me`, and RLS rightly lets `payments.view`
staff read every payment. Fixes on the draft: My ads banner payments
are now filtered to the signed-in user; `/admin/banners` auto-primes
the form with the **oldest unfulfilled banner payment** (buyer +
payment + reference in Notes — uploading links itself, re-primes
after every upload, the `?payment=` shortcut still wins); Delete is
now a tombstone via `0020_banner_lifecycle.sql` — `status = 'removed'`
disappears from every page (the public policy only ever exposes
`active`) while the buyer keeps a truthful card: **"Removed — this
banner is no longer running"**. **`RUN-THIS-IN-SUPABASE-13.sql` RAN
28 Dec** ("Success. No rows returned") — the 0020 trio is live:
removed banner invisible to anon even in-window, invisible to other
users, buyer still reads their own. Gate: tsc 0, build green (37
routes), eslint 9, test-premium **92/92** → suite **354/354** (only
test-premium touches `banners`, verified by grep). Draft (same URL):
**https://tonlists-4fix--tonlists.netlify.app**
Remaining: **reviewed and approved by Tony 28 Dec** ("perfect, it
worked great") → ONE `--prod` on 20 Jan = the promote.

**28 Dec — PROMOTE ATTEMPTED, STILL CREDIT-BLOCKED:** the full gate
was run fresh for the promote — tsc 0, build green (37 routes),
eslint 9 pre-existing, and **354/354** across all 14 runnable test
files — then one `netlify deploy --prod` was attempted. Netlify
answered `JSONHTTPError: Forbidden`: the account-credit exhaustion
block (a *draft* deploy with the same token succeeded the same day,
so it is credits, not auth). Nothing spent, nothing live. Next:
credits reset **20–21 Jan** → run the gate again (cheap) → one
`--prod`; or Tony adds credits/upgrade earlier → promote
immediately, gate is green now.

**28 Dec — SELLER AD STATS (free draft; RUN-14 RAN):** while
waiting for the promote, Tony picked "views + clicks" as the next
feature. `0021_ad_stats.sql` adds `listings.views_count` +
`listings.clicks_count` plus `bump_listing_stat()` — an atomic,
SECURITY DEFINER increment granted to the service role only (the
anon key cannot inflate counters; only `active` ads count, matching
the 0007 visibility policy — a removed/pending ad has no stranger
traffic anyway). Counting runs through **POST /api/track**: a view
beacon when a listing page mounts (`ViewTracker` — the owner's own
visits never count, the session resolves first so the owner check
can happen) and a click when "Chat with seller" is pressed
(`keepalive` so it survives the navigation). The route validates
uuid + kind, drops crawlers via a bot-UA regex (googlebot, curl,
headless Chrome, uptime pings, raw HTTP clients — in-app browsers
like WhatsApp deliberately pass, they're real readers) and bumps
with the service role; every failure path is a quiet `{ ok: false }`
so the beacon never surfaces an error. My ads shows **"N views · M
clicks"** per ad. **`RUN-THIS-IN-SUPABASE-14.sql` RAN 28 Dec**
("Success. No rows returned") — `test-stats` **16/16**: payload +
bot guards, anon/authenticated denied, views accumulate atomically,
removed ads don't count, kind/uuid no-ops, cleanup. (First run
failed 5 — the moderation trigger re-queued the test ad because the
service role has no `auth.uid()`; fixed with test-notify's trick: a
moment of `admin_users` rights so the owner can publish, revoked in
cleanup.) Suite now **370/370** (spot-checked test-featured 17/17
post-RUN-14). Live smoke: real UA → `counted:true`, bot →
`counted:false`, bad payload → 400. Gate: tsc 0, build green,
eslint 9. Draft (same URL): **https://tonlists-4fix--tonlists.netlify.app**
Remaining: Tony reviews → ONE `--prod` on 20 Jan.

**28 Dec — PROFILE VIEWS + FOLLOW SELLERS (free draft; RUN-15 RAN):**
Tony's next two asks: count profile views like ad views, and let
anyone follow a seller. `0022_follows_profile_views.sql` adds
`profiles.views_count` + `bump_profile_view()` — same rules as 0021
(atomic increment, SECURITY DEFINER, execute revoked from
anon/authenticated so only the server bumps; the owner's own visits
never count) — and a `follows` table: PK `(follower_id, seller_id)`
makes double-follows impossible, self-follow is blocked twice (RLS
with_check + check constraint), unfollow is limited to your own
rows, follows are publicly readable on purpose (follower counts are
social proof and back the Following page), seller_id index for
counts, policies drop-if-exists so the file stays idempotent.
Seller profiles now show **"N views"** next to member-since (hidden
until RUN-15; a fallback select keeps the page rendering when the
column doesn't exist) plus a **Follow button with the live follower
count** — "Your profile" for the owner, "Sign up to follow" when
logged out, optimistic toggle with upsert `ignoreDuplicates` so
double-clicks are a no-op. New **/following** page (header nav link,
desktop + mobile): the sellers you follow — "Following since" read
from the follows row, not the profile — plus their latest 24 active
ads. `/api/track` gained `kind="profile"`. Gate: tsc 0, build
green, eslint 9; `test-stats` **18/18** (the 0022 profile checks
lit up when RUN-15 ran) and the new `test-follows` **11/11**
(follow/unfollow, public follower counts, duplicates + self-follow
blocked, anon blocked, the seller cannot remove followers, follows
cascade with the account) — probe lesson: PostgREST HEAD requests
hide the 404 body, so the table probe must be a plain select.
**`RUN-THIS-IN-SUPABASE-15.sql` RAN 28 Dec** ("Success. No rows
returned") — suite now **383/383** (one more than the 382 estimated
at ship time: test-follows ended up with 11 checks, not 10;
spot-checked test-user-admin 27/27 post-RUN-15, the additive column
broke nothing). Live smoke: the seller page renders "0 views",
`kind="profile"` → `counted:true`, /following 200. Draft (same
URL): **https://tonlists-4fix--tonlists.netlify.app**
Remaining: Tony reviews → ONE `--prod` on 20 Jan.

**28 Dec — SHARE BUTTONS + SAVED ADS + REPLY BADGE + SIMILAR ADS (free draft; RUN-16 RAN):**
Tony picked four asks from the menu. **ShareButtons** on every ad
page: WhatsApp / X / Facebook / Copy link — URLs are built at click
time from `window.location.origin`, so they work on the draft, the
live site and a future custom domain with no redeploy; the OG
preview card already exists, so a shared link renders properly in
WhatsApp/X/Facebook. **Saved ads (0023):** a `saves` table, PK
`(user_id, listing_id)` (double-saves are a no-op), both FKs
cascade, and it is **private by design** — the select policy only
ever returns your own rows, so nobody can see your wishlist.
`SaveButton` on the ad page ("♡ Save this ad" / "♥ Saved", "Sign up
to save ads" when logged out, graceful no-op pre-RUN-16) plus a new
**/saved** page (header nav link, desktop + mobile) that renders
the cards and keeps vanished ads as a muted "no longer available"
line you can dismiss — nothing silently disappears. **Seller reply
badge:** `seller_response_stats()` in the same migration — a
SECURITY DEFINER SQL function pairing each buyer message with the
seller's next reply, counting only replies that came within 48h
over the last 90 days, returning just an average + a count (no
per-conversation data leaks: buyers can read the aggregate without
reading the messages). `ResponseBadge` (server component, zero
client JS) renders "⚡ Usually replies in ~2h" on profiles and ad
pages, hidden below 3 replies and hidden entirely until RUN-16.
**Similar ads:** a same-category live-ads grid at the bottom of
every ad page (featured-first ordering, self excluded). Gate: tsc
0, build green, eslint 9 pre-existing (zero new); the new
`test-saves` (11 checks) and `test-chat`'s 3 new reply-time checks
both SKIP cleanly pre-RUN-16 (13/13 + SKIP now → 16/16 after) —
the controlled-clock pair proves the 90-day window and the 48h cap
(reply_count must be exactly 2). Draft smoke: share block + Save
skeleton + Similar ads all in the HTML, the seller page's
"1<!-- --> view" line intact, /saved 200, badge correctly absent.
**`RUN-THIS-IN-SUPABASE-16.sql` RAN 28 Dec** ("Success. No rows
returned") — `test-saves` **11/11** and `test-chat` **16/16** right
after (the controlled-clock pair: exactly 2 in-window replies with
avg ≈15m — proving both the 90-day window and the 48h cap held),
suite now **397/397** across 17 runnable files. Draft (same URL):
**https://tonlists-4fix--tonlists.netlify.app**
Remaining: Tony reviews → ONE `--prod` on 20 Jan.

**28 Dec — CHAT POPUP: THREADS START WITH THEIR FIRST MESSAGE (free draft; RUN-17 RAN):**
Tony noticed pressing "Chat with seller" created the thread even
when nothing was typed — empty chats lingered in both inboxes.
`ChatButton` now opens a popup instead: a "Message the seller"
sheet (thumbnail + title/price, four tap-to-edit quick messages —
"Is this still available?", "What's your lowest price?", "Can I
come and see it?", "Is the price fixed?"), a textarea, Cancel/Send;
Esc, ✕ and the backdrop all close it. Nothing exists until **Send
message** is pressed — then `send_first_message()` (0024, NOT
security definer, so every RLS policy still applies) runs
atomically: guard rails first (not signed in / empty or >5000
chars / listing not found (RLS-filtered) / self-chat), get-or-create
the buyer's thread, insert the message, return both ids — so a
failed send can never orphan an empty thread. The popup fires the
same two beacons as before: the 0021 click on **button press** (stat
semantics unchanged) and the `/api/notify` new-message email on
success (the first message now emails the seller exactly like
messages 2..n do — wakes up with Phase C keys). RUN-17's second
half deletes every message-less conversation the old flow left
behind. Gate: tsc 0, build green, eslint 9 pre-existing (one new
`no-img-element` warning on the modal thumbnail suppressed with the
codebase's standard disable comment). `test-chat` +7 gated checks
(16/16 + SKIP now → **23/23** after): second send reuses the same
thread, whitespace-only/self/anon/missing-listing all rejected, the
thread dies with the listing. Probe lesson: PostgREST's missing-
function error reads "could not find the function … in the schema
cache", not just "does not exist" — probe regexes need both.
Fixture lesson: the moderation trigger re-queues non-admin writes,
so §13's test ad needed the momentary-admin trick (grant → set
active → revoke, as in test-stats) before the buyer's RLS could see
it. **`RUN-THIS-IN-SUPABASE-17.sql` RAN 28 Dec** ("Success. No
rows returned") — `test-chat` **23/23** right after, suite now
**404/404** across 17 runnable files, and a live sweep confirms
**0 empty chats left** in the database (1 real thread, 4 messages).
Draft (same URL): **https://tonlists-4fix--tonlists.netlify.app**
Remaining: Tony reviews → ONE `--prod` on 20 Jan.

**28 Dec — QUICK MESSAGES INSIDE THE CHAT (free draft):**
Tony's clarification: the popup wasn't quite what he meant — he
wants the quick messages in the thread itself. The chat composer
now shows buyer-only chips **directly above the "Type a message…"
input**: *Is this still available?* · *Is the price fixed?* ·
*Make an offer* (fills "I'd like to make an offer: ₦" so the amount
goes in). A shared `src/lib/quick-messages.ts` keeps both surfaces
in step — the pre-chat popup shows the same three plus *What's your
lowest price?* and *Can I come and see it?*. Pure UI, no schema
change: tsc 0, build green, eslint **8** (one below the old 9 —
the chips now read the chat page's previously-unused `conv`, which
clears that warning), suite stays **404/404**. Draft (same URL):
**https://tonlists-4fix--tonlists.netlify.app**
Remaining: Tony reviews → ONE `--prod` on 20 Jan.

**28 Dec — SELLER RATINGS & REVIEWS + SEEN ✓ + PWA (free draft;
RUN-18 RAN):** Tony picked three from the menu. **1. Reviews**
— a `reviews` table (0025): one review per buyer-seller pair,
written only by buyers with a real thread (the RLS insert policy
requires a conversation *with a message*, so strangers can't leave
fake reviews; self-reviews die twice — a check constraint and the
fact that you can't thread with yourself), public read (social
proof), author-only edit/delete. `seller_rating()` returns just an
average + count for the compact **★ 4.8 (12)** pill in the seller
card on every ad page; the profile page gains a full Reviews
section (average line, recent reviews with reviewer names, a
"No reviews yet" empty state) and a `ReviewForm` that only appears
for signed-in buyers who actually chatted — everyone else gets a
one-line explainer (guests and the seller see nothing), star
input, optional 2000-char body, edit / remove your own,
`router.refresh()` re-renders the server list. **2. Seen ✓** —
your messages now show "· Seen ✓" once the *other* side's read
pointer passes them; `conversations` joined the realtime
publication (same guarded block as 0002) and the chat subscribes
to its UPDATEs, so the tick flips live the moment the other
person opens the thread (optimistic temp rows are excluded —
their timestamp is the device clock, not the server's). **3. PWA**
— `app/manifest.ts` (installable: standalone, scope, 3 icons),
`viewport.themeColor` #059669, apple-touch icon; icons generated
to spec (192/512 rounded corners + a full-bleed maskable + 180
apple — white T on emerald, corner alpha verified). iOS detail:
the home-screen icon now launches **fullscreen like an app**
(`appleWebApp` metadata — title + status bar; Next 16 emits only
the standard `mobile-web-app-capable`, so the `other` field adds
Apple's legacy `apple-mobile-web-app-capable` too), and note iOS
never auto-prompts to install — Share → Add to Home Screen is
Apple's only route (confirmed working by Tony 28 Dec). No service
worker on purpose: installs don't need one (Next's PWA guide — a
manifest over HTTPS is the requirement) and an offline cache would
fight Netlify's instant deploys. Gate: tsc 0, build green, eslint
**8** pre-existing (ReviewForm follows the async-IIFE pattern —
zero new problems), `test-chat` **23/23** regression, new
`test-reviews` = **17 checks** SKIPs until RUN-18 → suite
**421/421** across 18 files after. Draft (same URL):
**https://tonlists-4fix--tonlists.netlify.app** — manifest,
icons, head tags and the reviews section smoke-verified.
**`RUN-THIS-IN-SUPABASE-18.sql` RAN 28 Dec** ("Success. No rows
returned") — `test-reviews` **17/17** right after (chatted buyers
can review, public read, average math, duplicates/self/anon/
unchatted/rating-7 blocked, author edits + delete work, strangers'
attacks filter to zero), suite now **421/421** across 18 runnable
files. Remaining: Tony reviews → ONE `--prod` on 20 Jan.

**28 Dec — "BEAT JIJI IN YABA" (free draft; RUN-19 PENDING):** six
Nigeria-specific features. **1. Swap deals** — `deal_type`
(sale|swap) on listings; a pure swap stores a **NULL price** (new
check: price ≥ 0, NOT NULL only for sales); Sell|Swap toggle on the
post + edit forms (hidden for Real Estate — always a sale there);
`priceLabel()` renders ₦X / **Swap** / Swap · +₦5,000 (chat threads,
My ads, cards, metadata all use it); swap ads are free. **2.
Three-way condition** — exactly **Brand New · Foreign Used · Locally
Used** pills with hints (foreign = UK/US used → blue badge, local =
used in Nigeria); RUN-19 relabels old `new`→brand_new and
`used`→locally_used *with the moderation trigger disabled* so no ad
re-queues, and the code normalizes legacy values until then (badges,
metadata and the edit-form pill stay correct pre-RUN-19). **3.
Sticky action bar** on ad pages — price/title row + two high-contrast
buttons **💬 Chat** and **🤝 Make an offer** (offer = a ChatButton
with preset "I'd like to make an offer: ₦", dark, `shopperOnly` so it
renders null for guests/owners and the two states never duplicate);
desktop gets the same pair as a two-button row. **4. Swipeable
gallery** — CSS scroll-snap strip + live counter + thumbnails, no
library; first image eager, rest lazy + `decoding="async"`. **5.
Campus landmarks** — seeded trio (UNILAG Main Gate, YabaTech, FCE
Akoka), `listing_landmarks` join (owner-only tags, public read, no
client writes to `landmarks`), max-3 chips on post/edit, 📍 chips on
ad detail only (no card N+1), and a "Near &lt;campus&gt;" filter on
/listings via a two-step query that degrades to no-filter pre-RUN-19.
**6. WebP lite** — `toWebp()` runs after `watermarkImage()` in post +
edit (q0.8, max 1600px, `.webp` + `image/webp`, jpeg fallback on
failure); no backfill of existing ads. Migration
`0026_swap_condition_landmarks.sql` → **`RUN-THIS-IN-SUPABASE-19.sql`
RAN 28 Dec** ("Success. No rows returned"). v1 died on 23514 — the
relabel UPDATE ran while the old two-value `listings_condition_check`
was still in place, so writing `brand_new` was rejected; fixed by
swapping the constraint FIRST (drop → trigger parked → relabel →
enable → add 3-value check), the failed batch was verified to have
rolled back completely (deal_type/landmarks absent, conditions still
new=3 / used=10 / null=7), libpg-query re-validated both files, and
the retry ran clean. Gate: tsc 0, build green, eslint **8** baseline
(no new setState-in-effect). **Full suite fresh after RUN-19:
442/442 across 19 files** — test-nigeria **21/21** (deal rules,
3 conditions + legacy value rejected, seed + RLS, tag ownership +
cascade), test-moderation **20/20** (the relabel re-enabled the
trigger correctly), test-catalog **23/23**, test-premium **92/92**,
test-saves **11/11** and every other file green (one transient
`fetch failed` in test-reviews — re-ran 17/17). Draft (same URL):
**https://tonlists-4fix--tonlists.netlify.app** — post-RUN-19 smoke
all 200 (deal/near/condition filters now hit real tables; the
relabelled ad shows its Brand New badge + JSON-LD NewCondition).
Remaining: Tony reviews → ONE `--prod` on 20 Jan.

**28 Dec — REVIEW ROUND: landmark prompts gone + smarter search +
Lagos cities (free draft; RUN-20 PENDING):** Tony's review of the
Yaba batch — the "Near a campus / landmark" prompts (the post-form
picker *and* the /listings dropdown) were not what he asked for; the
**search bar** should do the work. **(1) Both prompts removed** —
LandmarkPicker + the filter's Near select, their state, payloads,
chips and `LandmarkPicker.tsx` itself are gone (ad-page 📍 chips
stay, dormant — they only render if tags ever exist). **(2) Search
is now area-aware:** for `q=` on /listings the query's words match
landmark names/hints ("near unilag" → UNILAG Main Gate), the hint's
area segments ("Akoka", "Yaba"…) widen the location match so posts
*close to* the area come back even when the words aren't in the
title, any tagged ads join in, and plain keywords now match the
location text too ("yaba" finds ads IN Yaba). **(3) Lagos cities
completed** — `0027_cities_lagos.sql` adds 23 missing areas he named
plus the rest (Somolu **and** Shomolu spellings, Bariga, Alimosho,
Apapa, Gbagada, Ifako-Ijaiye, Ikoyi, Iyana-Ipaja, Kosofe, Lagos
Mainland, Maryland, Ogba, Ojota, Oshodi-Isolo, Akoka …) → Lagos 14
→ **37**; additive + idempotent, new rows sort after the original
seed. `RUN-THIS-IN-SUPABASE-20.sql` delivered, libpg-query OK,
**NOT YET RUN** — test-cities SKIPs its 2 new checks until then.
Gate: tsc 0, build green, eslint **8** baseline; test-locations
**36/36** (2 new checks replicate the exact page query for
"near unilag" + "near yaba"), test-cities **21 passed + SKIP**.
Draft (same URL): prompts verified gone from /post + /listings,
`q=near+yaba` returns the Yaba ads (2 cards), `q=yaba` returns 4,
ad page unchanged. **`RUN-THIS-IN-SUPABASE-20.sql` RAN 29 Dec**
("Success. No rows returned") — test-cities' 2 new checks went live
(**23/23**: Somolu + Shomolu + Bariga present, Lagos ≥ 30 areas).
**Full suite fresh after RUN-20: 446/446 across 19 files**, every
file green first-run (test-locations 36 with the 2 search checks,
test-nigeria 21, test-premium 92 …). Remaining: Tony reviews the
draft → ONE `--prod` on 20 Jan.

**29 Dec — review note 2: feature-duration dropdown + banner copy
(free draft, no SQL):** Tony's next pass on /post. **(1)** The green
banner at the top no longer promises anything about the last step —
it's just "✅ Free to post — this ad costs nothing." **(2)** The
review page's single "⭐ Feature this ad — ₦7,000 for 30 days" option
now carries a **dropdown of durations, lowest first, 7 days
pre-selected**: 7 / 14 / 30 days at **₦2,000 / ₦3,500 / ₦7,000**
(live `premium_settings`, admin-editable on /admin/payments). The
option's label, its description and the Publish button all follow the
chosen tier, and publishing sends `days` to checkout — the DB prices
7/14/30 per tier and refuses odd lengths (test-premium's tier checks
already cover this end to end). Pre-RUN-11 fallback = the old single
30-day option; picking a tier also selects the feature radio. Gate:
tsc 0 · build green · eslint **8** baseline; draft smoke /post
/listings /pricing all 200. Remaining: Tony's review → ONE `--prod`
on 20 Jan.

### ✅ Promote 1 batch (A1–A4) — built, tested, previewed 26 Dec, promote 20 Jan
- **A1 — cities (DB LIVE):** `0014_cities.sql` ran in Supabase (via
  `RUN-THIS-IN-SUPABASE-7.sql`, run twice — idempotent): `cities` table
  (207 seeded cities across all 37 states, child of `regions`), public
  read of active rows only, `admin_save_city` / `admin_delete_city`
  (settings.manage, audit-logged, rename cascades into
  `listings.location`, refuses delete while ads use it), and
  `admin_delete_region` now refuses while the region owns cities. One
  bug found by `test-cities` and fixed (`0f13a53`): the rename cascade
  used `left(location, length+1)` which appended the old name + comma —
  now `substr(location, length+1)`; prefix-safety simulated (Oldtown
  must not touch Oldtownie)
- **A2 — public seller profile:** `/seller/[id]` (avatar, ✓ Verified
  badge, member since, active-ad count, their ads, Person JSON-LD,
  Suspense shell → PPR) and the listing-page seller card links to it
  with "View profile →". Deployed on a free draft and verified
- **A3 — location deep-links + price guide:** the homepage hero line
  now lists the states with live ads (most first), each linking to
  `/listings?state=X`; `/listings` shows a price-guide bar
  (min / median / max + median marker) whenever a category filter is
  active. New `src/lib/locations.ts` maps free-text "City, State" to
  regions and aliases `FCT (Abuja)` ↔ `Abuja, FCT` — a real bug caught
  during A3: FCT's 3 ads matched neither the deep-link nor the state
  filter before the fix
- **A4 — city dropdown + city filter:** the post form's step 3 now
  offers the chosen state's seeded cities (with an "Other" escape hatch
  for towns not in the seed), and the `/listings` filter's city field is
  a dropdown grouped by state. Shared URLs carrying unknown cities fall
  back to a text box so the param is never silently dropped
- **Tests: 222/222** (167 baseline + 21 `test-cities` + 34
  `test-locations`); tsc 0, `next build` 30 routes, eslint exactly the
  9 documented pre-existing problems. Latest free draft (all batches,
  updated 28 Dec):
  `https://6b31d363a5f6ebc15b220d9c--tonlists.netlify.app`
- **Remaining in this batch:** A5 (Google site-verification meta —
  needs the tag from Tony; PARKED by Tony 26 Dec until the final
  launch push). Then ONE `netlify deploy --prod` on 20 Jan = Promote 1

### 🚧 Promote 2 batch — STARTED 26 Dec (build → free preview → ONE --prod)
- **Admin city manager (DONE, `cb44d8a`):** `/admin/catalog` gained a
  Cities section — add / rename (cascades into ad locations) / move
  between states / reorder / deactivate / delete, with a state filter
  showing per-state counts. Closes the A1 gap where `admin_save_city`
  and `admin_delete_city` had no UI
- **B1 — payments database (DONE — SQL ran 26 Dec, 56/56):**
  `RUN-THIS-IN-SUPABASE-8.sql` (same bytes as
  `supabase/migrations/0015_premium.sql`) creates:
  `premium_settings` (single row, publicly readable — every price ₦0
  and `free_allowance 0 = unlimited` at launch), `categories.post_fee_kobo`,
  `payments` + `entitlements` (RLS: read your own / staff read all,
  writes only via security-definer functions), `listings.featured_until`,
  the `enforce_post_limits` BEFORE-INSERT trigger (free slot → pack
  credit → paid posting fee, staff bypass), `create_payment_order`
  (price always read server-side; ₦0 grants instantly so NOTHING needs
  Paystack at launch), `settle_payment_order` (service-role / SQL
  editor / payments.manage only; amount-checked, idempotent),
  `admin_grant_entitlement` (payments.manage, audit-logged; featured
  with days=0 REVOKES), `admin_get/set_premium_settings`
  (settings.manage, audit-logged), `my_posting_state`,
  `is_pro_seller` (public badge check), new `payments.manage`
  permission (owner automatic + finance role)
- **`test-premium.mjs` (56 checks)** covers defaults → RLS/permission
  denials → free grants → stacking → admin grant + audit → settlement
  (mismatch / success / idempotent / unknown ref) → all three posting
  gates → settings round-trip → revoke. **56/56 GREEN after the SQL
  ran** (26 Dec) — the first run caught3 real bugs, all fixed in the
  same file: the grant core's guard rejected nested calls from
  create_payment_order (now internal-only, EXECUTE revoked from API
  roles), settle's mismatch `raise` rolled back its own failed-status
  UPDATE (now returns `{status:'failed'}`, failed = terminal), and the
  trigger's 1→0 credit decrement violated `quantity > 0` (relaxed to
  `>= 0`). Gate: tsc 0, build 30 routes, eslint 9 pre-existing,
  suite **278/278** (167 + 21 + 34 + 56)
- **B2 — Paystack routes + payments admin (DONE, built 26 Dec):**
  `POST /api/paystack/initialize` (session-token auth; the order is
  priced server-side by `create_payment_order` — ₦0 grants instantly,
  a real price hands off to Paystack's hosted checkout, graceful 503
  until `PAYSTACK_SECRET_KEY` exists) and `GET /api/paystack/callback`
  (verify-on-return server-to-server, settles via
  `settle_payment_order` amount-checked + idempotent, bounces back to
  the origin page with `?payment=success|failed`; open-redirect-safe,
  no webhook). New `/admin/payments` page: pricing card
  (settings.manage, entered in ₦, stored in kobo), recent-payments
  table (payments.view, buyer emails when users.view), manual grant
  form (payments.manage — search users, pro / featured / allowance,
  days=0 revokes a feature), plus the NAV entry. New
  `src/lib/payments.ts` (`startCheckout`, `postingState`, kobo
  helpers) for the C-phase UIs. **`test-checkout.mjs` 15/15** —
  boots `next start` and checks auth gates, the ₦0 grant + payment row,
  RPC validation → 400, priced order → 503, callback redirect guards.
  Gate: tsc 0, build **33 routes**, eslint 9 pre-existing (note:
  `eslint.config.mjs` now also ignores `.netlify/**` — deploy output
  polluted `eslint .`), suite **278/278 + 15/15 = 293**. Draft:
  `https://6b30631abb4b2b5a9523dc05--tonlists.netlify.app`
- **C1–C4 — the four product UIs (BUILT 26 Dec, pending SQL + review):**
  - **C1 featured ads:** `FeatureButton` (owner-only, on My ads rows +
    the listing page; price read from `premium_settings`, ₦0 at launch
    grants instantly, shows "Featured until …" after), ⭐ badge on
    `ListingCard`, featured chip on the detail page, and
    **featured-first ordering** on the homepage / `/listings`
    (default sort) / seller page. Ordering uses a new computed column
    (`0016_featured_order.sql` = `RUN-THIS-IN-SUPABASE-9.sql`, **ran
    26 Dec**): `listings_featured_rank` is 1 only while a boost is
    LIVE, so expired boosts drop back automatically — every list still
    has a fallback to plain newest-first if the function ever goes
    missing (verified live both before and after the SQL)
  - **C2 posting fees:** the post wizard shows the category fee
    banner + "Pay ₦X" button, and `onSubmit` checks
    `my_posting_state` BEFORE uploading photos and routes through
    `startCheckout({purpose:'post_fee'})` if payment is owed
  - **C3 Pro seller:** `GoProButton` (My ads header + own seller
    profile; live price, ₦0 → instant grant, flips to badge),
    ⭐ Pro chips on the seller page and listing seller card via the
    public `is_pro_seller` RPC
  - **C4 ad allowance:** My ads shows "Free ads: used/limit · pack
    credits" (hidden while unlimited = launch state), the post wizard
    shows usage + a "Buy a post pack" CTA when the allowance is
    exhausted (`{purpose:'ad_allowance'}`)
  - Shared: `PaymentReturn` component handles `?payment=success|failed`
    on every returnTo page (strips params, banner, `router.refresh()`)
  - **New `test-featured.mjs` (13 checks):** computed column, ordering
    before/after a grant, rank values, expiry drop-back, `is_pro_seller`
    flip, cleanup — **13/13 GREEN 26 Dec** right after RUN-9 ran
    (suite **306/306**). Also fixed a `test-premium` nondeterminism:
    the fee category was `cats[0]` (drifts with heap order after
    UPDATEs) and silently skipped a check when it landed on "Services"
    — now picks the first non-Services category, always 56
  - Gate: tsc 0, build green, eslint 9 pre-existing, suite
    **306/306** (draft at the time:
    `https://6b30798e5f4b1c9c316de697--tonlists.netlify.app`)
- **Manual bank transfer — second payment method (BUILT 27 Dec, needs
  RUN-10):** priced orders can now be paid before Paystack exists.
  - `POST /api/paystack/initialize` defaults to a local **chooser**:
    it creates the order and returns `/pay/<reference>?back=…` (works
    with no key). `method:'paystack'` keeps the old direct Paystack
    hand-off (503 without the key), and a `{ reference }` body **resumes
    an existing pending order** without creating a second row (400
    malformed / 404 unknown-or-not-yours via RLS / 400 unless pending /
    503 without the key)
  - New **`/pay/<reference>`** hub (client page, Suspense + `useParams`
    pattern): amount + purpose + reference, the **bank details** from
    `premium_settings` (public row) with copy-button and "use this as
    narration", an "I've sent the transfer" claim, and — when
    `GET /api/paystack/config` says the key exists — a "Pay with card"
    button that resumes the same order. Polls every 10s while pending;
    on success bounces to `?back=…?payment=success` so `PaymentReturn`
    fires exactly like a Paystack return. Failed = terminal view with a
    Back link; unknown/foreign reference = "Payment not found"
  - `/admin/payments` gained a **bank-details editor** (Bank name /
    Account number / Account name — 0017 columns on `premium_settings`;
    NULL = transfer off, blank save clears, `admin_get/set` extended;
    the old 5-arg overload is dropped first so PostgREST never sees an
    ambiguous pair) and an **"Awaiting bank transfer"** list with
    **Mark as received** → `settle_payment_order(reference, order's own
    amount)` — `payments.manage`, enforced inside the RPC; wrong amount
    marks the row failed instead
  - **`RUN-THIS-IN-SUPABASE-10.sql` (0017) RAN 27 Dec** ("Success. No
    rows returned") — the admin bank-details card loads, the `/pay`
    hub shows details once they're entered on `/admin/payments`, and
    all 3 new test-premium checks pass
  - **Post wizard promo (27 Dec):** the wizard now says **"Free to
    post"** out loud (green banner while everything is ₦0 — it used to
    render nothing) and the publish button drops "— free" once a
    category fee applies; step 4 is an **either/or pick** with **no
    default** — the wizard waits: Publish is disabled and reads
    "Choose how to publish" until the owner actively picks **Post for
    free** (sub-text promises the promo stays available from My ads) or
    **⭐ Feature this ad** (live price from the public `featured_kobo`)
    — choosing feature runs the C1 `featured_ad` checkout right after
    the ad is created — instant grant at ₦0, `/pay` hub when priced;
    the ad itself is live either way — and only an explicit Publish
    click publishes: Enter / implicit submission is blocked, the button
    mirrors the pick
  - **Tests respect raised prices (27 Dec):** Tony raised prices on
    `/admin/payments` (feature ₦1,000 · pro ₦2,000 · pack 5 ₦5,000) —
    `test-premium`/`test-checkout` stash the live `premium_settings`
    row, force launch-free for the run, and restore it exactly in
    `finally` (a hardcoded zero-restore had wiped the config once)
  - Tests: `test-checkout` 15 → **20/20** (chooser URL, hub renders,
    config endpoint, resume malformed/unknown/503 guards);
    `test-premium` 56 → **59/59**. Gate: tsc 0,
    build green, eslint 9 pre-existing, suite
    **314/314**. Latest draft (all batches, 28 Dec):
    `https://6b31d363a5f6ebc15b220d9c--tonlists.netlify.app` (homepage /
    pricing / listings / admin-banners / config all 200)
- **Next in order:** ~~(1) run SQL → (2) test-premium → (3) B2 →
  (4) C1–C4 → (5) RUN-9 → (6) test-featured → (7) Tony's review →
  (8) RUN-10 → (9) test-premium 59~~ **ALL DONE 26–27 Dec** →
  (10) Tony reviews the bank-transfer draft → (11) ONE `--prod` =
  Promote 2

### ⚠️ PRODUCTION DEPLOYS PAUSED — Netlify credits (confirmed 26 Dec 2026)

Every **production** deploy fails with the same **account-level** error:

> `{"error":"Account credit usage exceeded - new deploys are blocked until credits are added"}`

- **Confirmed genuine, not a bug.** Netlify's own banner states the account
  "has used its full credit allowance for this billing cycle". The cause is
  arithmetic: **20 successful production deploys × 15 credits = 300**, exactly
  the Free plan's monthly allowance (13 of them on 21 Dec). The API's
  `used: 0` counter was never trustworthy — it also reports `sites: 0` while
  a site exists. **No support ticket needed.**
- **What Netlify added instead:** **30 operational credits** to keep published
  sites serving. They cannot pay for production deploys. If they too run out
  the site is suspended — so a big traffic spike before the reset is the one
  thing to watch (roughly 1.5 GB / ~150k requests of headroom, drawn down by
  visitor traffic).
- **Reset: 20–21 Jan 2027** (banner says 20 Jan, API says 21 Jan — timezone),
  then 300 credits again = 20 more production deploys.
- **Live site unaffected:** still serving the Stage 7 build
  (`6b2edc91…`, state `ready`, homepage + `/listings` verified 200).
- **Rollback still works while paused** — proven with a no-op restore of
  the current deploy (200, `deploy_id` unchanged). If a future build ever
  goes out wrong, restoring `6b2edc917e13969e645d17e9` fixes it.
- **GitHub continuous deployment is connected** (`tmarketplace/marketplace`,
  branch `master`) and `netlify.toml` (`fe47b8d`) makes a Git build match CLI
  deploys (`npm run build` → publish `.next` → `@netlify/plugin-nextjs`) —
  verified, since a draft deploy picked `netlify.toml` up as its config file.
  **Note:** a push to `master` triggers a *production* build, which will be
  rejected until 20 Jan. Use `netlify deploy` (draft, free) to test instead.
- **To finish:** on **20 Jan**, run `netlify deploy --prod` (15 credits of the
  fresh 300) — or upgrade to Personal/Pro any time to go live sooner. The Free
  plan is a **hard limit**: its credits cannot be bought. Nothing else pending.
- **Habit going forward:** batch changes → test on a free draft deploy →
  **one** production deploy per batch. 20/month is plenty when you stop
  deploying per tweak.
- **Until then the kill switch is SQL-only** — run in the Supabase SQL
  Editor if smart moderation ever needs turning off:
  `update public.moderation_settings set auto_publish = false;`

### ✅ Phase 4 — Smart moderation (DB LIVE 25 Dec 2026, UI previewed 26 Dec, promote 20 Jan)
- **Database `0013_trust_moderation.sql`** ran in Supabase (via
  `RUN-THIS-IN-SUPABASE-6.sql`): single-row `moderation_settings` — hidden
  from the API (RLS on, no policies) — holding the **kill switch**
  `auto_publish` plus `min_account_days` (7) and `min_approved_ads` (1);
  `moderation_risk_flags()` returns `new_account` / `rejected_ad` /
  `open_report`; `trust_profile()` is computed live (nothing to drift);
  `moderate_listing()` replaced so **trusted sellers publish instantly**
  while everyone else still queues, and an ad you rejected
  (`status='removed'`) always comes back through the queue when edited —
  nobody can self-reverse a reject
- **RPCs:** `admin_get_moderation_settings` / `admin_set_moderation_settings`
  (`settings.manage`, audit-logged as `settings.moderation`) and
  `admin_queue_reasons` (`ads.view`) — all `security definer`; the script
  ends with `notify pgrst, 'reload schema'` so PostgREST picks them up
- **New `/admin/moderation` controls:** a "Smart moderation" card (kill
  switch toggle + both thresholds, owner/administrator only, save is
  audit-logged) and per-ad "why it's waiting" badges under each queued ad —
  *New seller* / *Has rejected ad* / *Open report* plus a member-age &
  approved-ads summary. **Built, typecheck/build/lint clean, committed, and
  deployed as a FREE draft on 26 Dec** at
  `https://6b2fa369791ce6a8e0950e26--tonlists.netlify.app` (exit 0, 0
  credits). Tony reviewed it: the kill switch reads **On** with thresholds
  **7** and **1**. Checked independently that all six Phase 4 markers were
  present in the served JS and that `site.deploy_id` was unchanged
  afterwards, so production was not touched. The queue was empty during the
  review, so the badges themselves rest on `test-trust.mjs`'s queue-reason
  assertions rather than on a human eyeball.
  **Remaining: promote to production on 20 Jan** — until then the kill switch
  on the live site is only reachable via SQL.
- **Two SQL bugs caught before it ran:** a `end;` that must be `end if;`
  (line 155 — the syntax error you hit), and `admin_queue_reasons` reading
  `p.risk_flags` off a **jsonb** alias (JSON keys are not columns). Both
  fixed; the whole file then re-verified column-by-column against 0001/0004/
  0005/0010/0011
- **Test:** `node scripts/test-trust.mjs` — **22/22**: new seller→pending,
  trusted→active, kill switch off→pending, rejected→re-queue, risk flags,
  settings permission gates, queue reasons, settings invisible to PostgREST.
  It briefly relaxes `min_account_days` and restores the production defaults
  (`true / 7 / 1`) in a `finally` block, so a failure can't leave it changed
- **Rollback (instant):**
  `update public.moderation_settings set auto_publish = false;` — or re-run
  0007's `moderate_listing()` body for a full undo
- **Test suite now 167/167.** The service-role key is in `.env.local`, so
  test-rbac (28), test-user-admin (27), test-admin-ads (17) and
  test-catalog (23) run for the first time instead of SKIPping. Three
  pre-existing test bugs fixed along the way: `test-admin-ads` passed the
  session instead of the client to `makeListing()`; `test-user-admin`
  expected `user.suspend` where 0011 writes `'user.' || p_status` →
  `user.suspended`; `test-admin-ads` expected an RLS *error* on delete when
  RLS actually filters the row (asserted on the row surviving instead)
- **Known limitation (not a bug):** `rejected_ad` clears as soon as the
  rejected ad is edited back to `pending`, so a once-rejected seller who is
  otherwise trusted can auto-publish their *next* new ad. Fixable later with
  a history-based flag (0014) if you want rejects to stick permanently

### ✅ Stage 7 — Full site redesign (LIVE 24 Dec 2026)
- Homepage hero / icons / how-it-works / trust strip, `/listings` filter
  sidebar + mobile sheet + active-filter chips, listing detail (gallery,
  seller card, safety tips, sticky mobile chat bar), 4-step post wizard with
  live preview, my-ads stats + status tabs, chat polish, admin/auth/404
  token pass
- Documented in `STAGE-7-REDESIGN.md` (marked LIVE), typecheck + build clean,
  live-verified page by page on Netlify

### ✅ Phase 3 — Categories & Locations (LIVE 24 Dec 2026)
- **Database `0012_catalog.sql`** ran in Supabase (via
  `RUN-THIS-IN-SUPABASE-5.sql`): `categories` (8 seeded, `kind` drives the
  property form, `no_condition` hides New/Used), `countries` (Nigeria/NGN)
  and `regions` (37 states) — all with public read of **active rows only**
  (RLS) and no public writes. Admin RPCs (`admin_save_category`,
  `admin_delete_category`, `admin_save_country`, `admin_delete_country`,
  `admin_save_region`, `admin_delete_region`) require `settings.manage`,
  are audit-logged, **cascade renames into existing ads**, and refuse to
  delete anything still in use ("deactivate instead")
- **New `/admin/catalog` page** ("Categories & locations" in the sidebar,
  owner + administrator only): add/rename/reorder/deactivate/delete
  categories, countries (with currency) and states — the property form
  follows a category's *kind*, so renaming "Real Estate" keeps its form
- **Public site now reads the DB**: home chips, browse filter chips +
  state dropdown, post/edit form dropdowns — all fall back to the original
  hardcoded lists if the tables are ever missing, so behaviour is identical
  (verified live: same 8 chips, same 37 states, 19 ads listed)
- **Verified & deployed:** SQL grammar-parsed pre-run, post-run API probes
  all green (9/9: seeds, RLS deny, RPC guards, Phase 1/2 surfaces intact),
  typecheck + `next build` clean, new code lint-clean (the 2 known
  pre-existing my-ads errors untouched), baseline tests 50/50 against the
  new schema, live on Netlify 24 Dec 2026 (deploy `6b2dc0e5366a4d61d33a37e8`)
- **Test:** `node scripts/test-catalog.mjs` — SKIPs until
  `SUPABASE_SERVICE_ROLE_KEY` is in `.env.local` (same gate as the others)
- **Deferred from the plan (no public behaviour uses them yet):**
  subcategories, per-category fees/expiry (wait for Phase 5), cities
  table (city stays a free-text field as today)

### ✅ Phase 2 — Marketplace Administration (LIVE 24 Dec 2026)
- **Database `0011_user_admin.sql`** ran in Supabase (via
  `RUN-THIS-IN-SUPABASE-4.sql`): `user_moderation` table (hidden, no RLS
  policies), `profiles.verified` badge, suspension lockout triggers
  (suspended accounts cannot post/edit ads, message, chat or file reports),
  self-verification blocked by trigger, granular ad permissions enforced in
  the database (`ads.approve` / `ads.reject` / `ads.delete` — a moderator
  truly cannot delete ads now), `admin_ads()` tightened from `is_admin()` to
  `ads.view`
- **New `/admin/users` page** (nav item + dashboard card): search every
  account by email/name/ID, Suspend / Ban / Restore, grant/remove the ✓
  Verified badge, expand a row to see that account's ads + reports. Owner
  account and your own account are protected (also enforced in the DB)
- **Public:** listing pages show "Sold by … ✓ Verified"
- **RPCs:** `admin_list_users`, `admin_set_user_status`,
  `admin_verify_user`, `admin_user_reports` — all permission-checked and
  audit-logged (`user.suspended` / `user.banned` / `user.restore` /
  `user.verify` / `user.unverify` — 0011 builds the first two as
  `'user.' || p_status`)
- **Verified & deployed:** SQL grammar-parsed pre-run, post-run API probes
  all green (8/8), typecheck + `next build` clean, lint clean, baseline
  tests 50/50 passing against the new schema, live on Netlify 24 Dec 2026
  (deploy `6b2db0351d043204b4531ba7`)
- **Test:** `node scripts/test-user-admin.mjs` — SKIPs until
  `SUPABASE_SERVICE_ROLE_KEY` is in `.env.local` (same gate as test-rbac)

### ✅ Phase 1 — Admin Foundation (LIVE 23 Dec 2026)
- **Database `0010_admin_foundation.sql`** ran in Supabase: staff roles
  (owner / administrator / moderator / support / finance), 17 granular
  permissions, `has_permission()`, `admin_me()`, owner-protection triggers,
  audit log + triggers (`admin_audit_logs` — auto-logs approve/reject/hide/
  restore/delete). Tony is `owner`/`active` in `admin_staff`; his missing
  `admin_users` row was added too (the old PART 3 placeholder email had
  never been replaced, which is why `/admin` used to deny him)
- **New admin UI** (split from the old 675-line page): sidebar layout with
  `/admin` (dashboard), `/admin/moderation`, `/admin/ads`, `/admin/reports`,
  `/admin/staff` (owner only), `/admin/audit` — every page checks permissions
  and the database enforces them regardless
- **Verified & deployed:** SQL grammar-parsed pre-run, post-run API probes
  all green, typecheck + `next build` clean (all 6 routes), lint clean,
  baseline tests 50/50 passing, live on Netlify 23 Dec 2026
- **Test:** `node scripts/test-rbac.mjs` — SKIPs until
  `SUPABASE_SERVICE_ROLE_KEY` is in `.env.local` (same gate as test-admin-ads)

### ✅ Working in production right now
- **Phase A:** password reset pages, full ad editing, branded share image
- **Phase B:** moderation — every new/edited ad waits in `/admin` queue until
  Tony approves. SQL `0007` + `0008` **run**; Tony's account **is admin**
  (`admin_users` + `admin_staff` owner); approve/reject tested live and working
- **Phase D:** branded 404 page live; GoatCounter script built but **inactive**
  (no site code set yet)
- **Phase E:** admin ad manager — now split across `/admin/ads` (all ads with
  search, owner emails, hide/restore/delete), `/admin/moderation` (queue) and
  `/admin/reports`. SQL `0009` **run** via `RUN-THIS-IN-SUPABASE-2.sql`
- **Tests:** 50/50 passing (`test-chat`, `test-moderation`, `test-dupes`,
  `test-report`); 5 SKIP until keys arrive (`test-notify`, `test-admin-ads`,
  `test-rbac`, `test-user-admin`, `test-catalog`)
- **Git:** everything committed and pushed to GitHub `master`
  (latest includes Phases 1 + 2 + 3); last production deploy verified
  24 Dec 2026 (home/browse chips + state dropdown now DB-driven)

### ⏸ Blocked on ONE thing: Tony's real email address
His Tonlists account uses `tony@gmail.com` which is **not a real inbox** — so
password resets, Brevo sender verification and GoatCounter signup can't be
completed yet. He said he'll replace it soon.

### ▶ When he has the real email — do this in order
1. Sign up on Tonlists with the real email → run the admin snippet with it
   (section 5) → old account abandoned
2. Supabase → Authentication → URL Configuration → Site URL
   `https://tonlists.netlify.app` + Redirect URL `https://tonlists.netlify.app/**`
   (fixes "Forgot password" emails)
3. **brevo.com** free signup → Senders → verify that email → SMTP & API →
   generate API key
4. **goatcounter.com** signup → add site code `tonlists`
5. Fill the 4 values in `.env.local`: `SUPABASE_SERVICE_ROLE_KEY` (Supabase →
   Settings → API), `BREVO_API_KEY`, `BREVO_FROM_EMAIL`,
   `NEXT_PUBLIC_GOATCOUNTER_CODE=tonlists` (details in sections 7 & 8)
6. Put the same 4 in Netlify → Environment variables → Trigger deploy
7. Test: `npm run dev` + `node scripts/test-notify.mjs` (real emails land in
   mailinator inboxes) and `node scripts/test-admin-ads.mjs`
8. `netlify.cmd deploy --prod` → verify live: post ad → approve → owner
   receives "Your ad is live" email; chat message → recipient gets email

### 🛠 How to resume after a restart
- Open this folder (`Desktop → My Website → marketplace`) and say:
  **"read LAUNCH.md section 0 and continue"**
- Deploy command: `netlify.cmd deploy --prod` (stop anything on port 3000 first)
- Never delete `.env.local`, `.netlify/`, or the `RUN-THIS-IN-SUPABASE*.sql`
  files on the Desktop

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

## 5. Moderation (you approve ads before they go live)

Every **new**, **edited**, **relisted** or **resubmitted** ad waits in a
review queue until you approve it. Buyers never see unapproved ads.

1. Run `supabase/SETUP-ALL-IN-ONE.sql` in the Supabase SQL Editor — it's
   the one-file version of `0007_moderation.sql` + `0008_chat_read_clock.sql`
   + the admin snippet (Dashboard → SQL Editor → New query → paste → edit
   your login email at the bottom → Run)
2. You're the admin once that query shows your email in the results table
3. Run `RUN-THIS-IN-SUPABASE-2.sql` (= `0009_admin_ads.sql`, no edits
   needed) — this adds the full ad manager
4. Open **https://tonlists.netlify.app/admin** — three tabs:
   **Queue** (approve/reject), **All ads** (search any ad, see its owner,
   hide/restore/delete), **Reports** (mark reviewed/dismiss/Hide ad),
   with live stats across the top
5. Your "My ads" page shows a 🛠 Moderation link with the waiting count

Notes:

- Existing ads stay live — only posts made from now on go through review
- **Your own ads (as admin) go live instantly** — the queue only shows
  other people's ads. Test the queue from a second account
- A rejected ad goes back to the queue automatically when its owner edits it
- Re-running the seed script later puts seed ads in review too — approve
  them in /admin (or add `tonlists.seed@mailinator.com` to `admin_users`)
- Test it anytime: `node scripts/test-moderation.mjs`

## 6. Housekeeping

- **Seed ads** (14 demo ads) are owned by `tonlists.seed@mailinator.com` /
  `TonlistsSeed2026!` — log in → "My ads" → delete them as real ads replace them
- **Reports + pending ads** are reviewed at `/admin` (after 0007 is run)
- **Automated tests:** `node scripts/test-chat.mjs`, `node scripts/test-report.mjs`,
  `node scripts/test-dupes.mjs`, `node scripts/test-moderation.mjs`,
  `node scripts/test-admin-ads.mjs` (needs service role key in `.env.local`),
  `node scripts/test-notify.mjs` (needs email setup below + `npm run dev`)
- **Deploy:** `netlify.cmd deploy --prod` (stop `npm run dev` first)
- **Email confirmation** in Supabase Auth is OFF for fast signup — turn it on
  in the dashboard once you have real users fighting spam

## 7. Email notifications (chat + ad decisions)

Tonlists emails people when someone messages them about an ad, and when you
approve or reject an ad. Built into `/api/notify`, sent through **Brevo**
(free plan: 300 emails/day, no credit card).

One-time setup:

1. **Brevo account** — https://brevo.com → free signup → confirm your email
2. **Verify the sender** — Brevo → Senders → Add sender → enter the address
   mail should come FROM (your own Gmail/outlook is fine) → click the
   confirmation link Brevo emails you
3. **API key** — Brevo → SMTP & API → API keys → Generate → copy it
4. **Service role key** — Supabase dashboard → Settings → API →
   `service_role` (secret) → copy it
5. Fill these three in `.env.local` (bottom of the file — never commit it):

   ```ini
   SUPABASE_SERVICE_ROLE_KEY=eyJ...
   BREVO_API_KEY=xkeys-...
   BREVO_FROM_EMAIL=you@gmail.com
   ```

6. Add the **same three** in Netlify → Site configuration → Environment
   variables → Add a variable (once each), then
   **Deploy → Trigger deploy → Deploy site** (env changes need a redeploy)
7. Test locally: run `npm run dev`, then `node scripts/test-notify.mjs`
   — it emails throwaway mailinator inboxes and checks all the guards

Notes:

- Message emails go to the **other** person in the chat; decision emails go
  to the ad's **owner**
- Spam guards: already-read threads are skipped, one email per 10 minutes
  per conversation, replayed requests are ignored, messages older than
  5 minutes never mail
- Approved/rejected emails are admin-only — a normal user calling
  `/api/notify` gets a 403
- Outgrown Brevo? Swap the provider inside `src/lib/email.ts` only
- Keys must stay server-side: plain `BREVO_*`/`SUPABASE_SERVICE_ROLE_KEY`
  names (no `NEXT_PUBLIC_` prefix), `.env*` is gitignored

## 8. Analytics (see who visits — free, no cookies)

**GoatCounter** — free, no cookies, so there's no consent banner to build.

1. https://goatcounter.com → sign up (free for non-commercial sites)
2. Add a site with code `tonlists` → you get `tonlists.goatcounter.com`
3. Fill it in `.env.local`: `NEXT_PUBLIC_GOATCOUNTER_CODE=tonlists`
4. Add the same variable in Netlify → Environment variables →
   **Deploy → Trigger deploy → Deploy site**
5. Views show up at goatcounter.com within ~10 seconds of a visit

Notes:

- Until the variable is set, the site simply loads no tracking script
- Adblockers hide some visits from any analytics tool
- The branded 404 page lives in `src/app/not-found.tsx`
