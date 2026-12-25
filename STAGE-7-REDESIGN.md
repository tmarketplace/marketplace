# Stage 7 — Website Redesign (Design Doc)

**Status:** awaiting approval before any code is written.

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
