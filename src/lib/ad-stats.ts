// Shared logic for the ad view/click counters (0021/0022): what
// counts as a trackable hit, and how to bump it. Kept pure so the
// tests can import it directly — node strips the types.
//
// Counting lives server-side in POST /api/track: the browser sends
// the beacon, this module decides whether the hit is legitimate.
//   view     → a listing page was opened (id = listing id)
//   click    → "Chat with seller" was pressed (id = listing id)
//   profile  → a seller profile page was opened (id = profile/user id)

export const AD_STAT_KINDS = ["view", "click", "profile"] as const;
export type AdStatKind = (typeof AD_STAT_KINDS)[number];

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Payload guard for POST /api/track — anything else is a 400. */
export function isAdStatId(id: unknown): id is string {
  return typeof id === "string" && UUID_RE.test(id);
}

export function isAdStatKind(kind: unknown): kind is AdStatKind {
  return (
    typeof kind === "string" &&
    (AD_STAT_KINDS as readonly string[]).includes(kind)
  );
}

// Scripted traffic we never count: crawlers, link-preview unfurlers,
// headless browsers, uptime pings and raw HTTP clients. A real
// browser never matches; a missing User-Agent is treated the same
// way (every browser sends one, so its absence means a script).
// In-app browsers (WhatsApp, Telegram, …) are real readers and are
// deliberately NOT matched — their full browser UAs pass through.
const BOT_RE =
  /bots?\b|crawler|crawl|spider|slurp|preview|headless|lighthouse|monitoring|uptime|pingdom|scrapy|libwww|googlebot|bingbot|yandex|baidu|facebookexternalhit|slackbot|discordbot|twitterbot|linkedinbot|embedly|redditbot|pinterest|python-|curl\/|wget\/|axios|okhttp|go-http-client|java\/|node-fetch/i;

export function isBotUserAgent(ua: string | null | undefined): boolean {
  if (!ua) return true;
  return BOT_RE.test(ua);
}
