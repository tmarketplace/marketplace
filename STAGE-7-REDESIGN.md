# Stage 7 — Website Redesign (Design Doc)

> **Status (25 Dec 2026):** ✅ **LIVE.** Code complete and deployed — typecheck,
> `next build` and local HTTP checks passed, then `netlify.cmd deploy --prod`
> succeeded and every redesigned page was verified on
> https://tonlists.netlify.app (home, browse incl. sidebar + filters, listing
> detail incl. seller card + sticky mobile bar, post wizard, auth, admin, 404).

## Current state
- Plain white/zinc UI, Geist font, emerald accent (`Header`, `Footer`, `globals.css`).
- Homepage: hero + search, category grid (8), latest ads (8).
- 22 routes: public (home, listings, listing detail, post, login/signup, terms/privacy), user (my-ads, edit, chat), admin (8 pages).
- Mobile works but is an afterthought: tiny nav, no bottom actions, cards in 2-col grid.

## Design goals
1. Modern classifieds look — bolder hero, card-based layout, clearer typography scale.
2. Mobile-first — thumb-reachable actions, sticky bottom bar (Browse / Post / Chat), bigger tap targets.
3. Trust and local feel — Nigerian context: NGN prices, states/cities, safety tips surfaced.
4. Consistent design tokens — one palette + spacing scale in `globals.css`, reused everywhere.
5. No routing or data changes — same pages, same Supabase queries; pure presentational upgrade.

## Scope

### A. Foundation
- `globals.css`: design tokens (colors, radius, shadows), remove broken auto-dark (site stays light), fix Arial font fallback.
- Shared button/input/card patterns via Tailwind utility classes.

### B. Public pages
- **Header:** sticky, cleaner logo lockup, desktop nav + avatar menu, mobile icon nav.
- **Footer:** richer (category links, safety blurb, socials placeholder).
- **Homepage:** stronger hero (gradient/pattern, location hint), category chips with icons, "Latest ads" section, how-it-works strip, trust/safety strip.
- **/listings:** filter sidebar (desktop) / filter sheet (mobile), better search bar, active filter chips, improved empty state.
- **Listing detail:** bigger gallery, NGN price formatting, seller card, state badge, safety tips box, sticky mobile contact bar (Chat).

### C. User area
- **Post flow:** stepper (Details, Photos, Location, Review), larger inputs, live preview card.
- **My ads:** status tabs, card rows with actions (edit/pause/delete), stats.
- **Chat:** cleaner bubbles, better mobile layout.

### D. Business profiles (lightweight)
- Reuse existing listing owner info: add a simple seller profile section on the listing page (avatar, name, member since, active listings count). No new tables in Stage 7; full business profiles deferred to later stages.

### E. Admin
- Keep functional; align colors/spacing with new tokens only.

## Out of scope (later stages)
- Cities table + localization (Stage 6 finish).
- Payments UI / premium badges (Stage 5).
- Automated moderation UI (Stage 4).
- Phase C (Brevo emails + GoatCounter) — last.

## Approach
1. Tokens + `globals.css` + shared components.
2. Header/Footer.
3. Homepage.
4. Listings + detail.
5. Post / My ads / Chat.
6. Admin token pass.
7. Typecheck + `next build` -> `netlify.cmd deploy --prod`.

## Risk
Low — presentational only. Existing 50/50 tests unaffected; 2 pre-existing my-ads lint errors left untouched.

## Progress (25 Dec 2026)
- [x] **A. Foundation** — `globals.css` tokens + `.btn` / `.btn-primary` / `.btn-ghost` / `.card` / `.field` / `.field-lg` / `.chip` / `.hero-wash` / `.pb-safe-bar` / `.no-scrollbar`; broken auto-dark removed; Geist font fixed.
- [x] **B. Public pages**
  - Header (done in checkpoint `9270628`) — sticky, avatar/nav, mobile menu.
  - Footer (done in checkpoint `9270628`) — richer links + safety blurb.
  - Homepage — `hero-wash` hero with location hint + search, icon category cards, latest ads, "How Tonlists works" strip, trust/safety strip.
  - `/listings` — desktop filter sidebar, collapsible mobile filter sheet, pill category chips, active-filter chips with one-tap remove, NGN min/max labels, improved empty state + skeletons.
  - Listing detail — bigger gallery with photo counter, state + condition badges, seller card (initials avatar, name, ✓ Verified, member since, active ads), safety tips box, sticky mobile contact bar with Chat button.
- [x] **C. User area**
  - Post flow — 4-step stepper (Details → Photos → Location → Review) with per-step validation, larger inputs, live preview card (desktop sidebar + mobile on Review).
  - Edit ad — larger `.field-lg` inputs (same form logic untouched).
  - My ads — stats cards, status tabs (All / Active / In review / Sold / Removed) with counts, responsive card rows (Edit / Mark sold·Relist / Delete).
  - Chat — cleaner inbox cards, refined bubbles, tighter mobile thread layout.
- [x] **D. Business profiles (lightweight)** — seller profile section on listing detail, no new tables.
- [x] **E. Admin** — token pass only (emerald classes → `brand*` tokens, shared `.card`), behaviour untouched.
- [x] Auth pages + 404 given the same card/field/button tokens.
- [x] Typecheck + `next build` clean; no new lint errors (pre-existing my-ads / UnreadBadge errors only); local `next start` checks returned 200 on `/`, `/listings` (incl. filters), `/listings/[id]`, `/post`, `/my-ads`, `/chat`, `/login`.
- [x] **Deploy** — `netlify.cmd deploy --prod` succeeded (needed a temporary fetch-retry preload, `retry-fetch.cjs`, to ride out intermittent TLS resets to `api.netlifysdk.com` / `api.netlify.com`; the deploy itself is unchanged and does not depend on it).
- [x] Verified live on https://tonlists.netlify.app after deploy (home, browse with sidebar + active filters, listing detail with seller card + sticky mobile chat bar, post wizard, login/signup, admin, 404).
