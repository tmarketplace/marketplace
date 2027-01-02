/**
 * Tap-to-fill message starters (0024): chips above the chat
 * composer (buyers only, Tony's ask 28 Dec) and in the pre-chat
 * popup. `text` is what lands in the input — label and text match
 * everywhere except "Make an offer", which seeds an amount for the
 * buyer to fill in.
 *
 * A free ad (price 0) gets its own set: "Is the price fixed?",
 * "Make an offer" and "What's your lowest price?" all ask about a
 * price that is already Free — the same reason the ad page hides its
 * Make-an-offer button and the Negotiable/Fixed pill for free ads.
 */

export type QuickMessage = { label: string; text: string };

/** The three shown directly above the "Type a message…" input.
 *  Private on purpose — callers go through chatQuickMessages(price)
 *  so a free ad can never be handed the price-question chips. */
const CHAT_QUICK_MESSAGES: QuickMessage[] = [
  { label: "Is this still available?", text: "Is this still available?" },
  { label: "Is the price fixed?", text: "Is the price fixed?" },
  { label: "Make an offer", text: "I'd like to make an offer: ₦" },
];

/** The full set in the popup (the thread starters + two more). */
const POPUP_QUICK_MESSAGES: QuickMessage[] = [
  ...CHAT_QUICK_MESSAGES,
  { label: "What's your lowest price?", text: "What's your lowest price?" },
  { label: "Can I come and see it?", text: "Can I come and see it?" },
];

/**
 * Free ads keep two chips, not one — a lone "Is this still available?"
 * looks broken in the bar, and for a giveaway "can I come and see it?"
 * is the real question (both strings already ship above).
 */
const FREE_QUICK_MESSAGES: QuickMessage[] = [
  { label: "Is this still available?", text: "Is this still available?" },
  { label: "Can I come and see it?", text: "Can I come and see it?" },
];

/**
 * Price-aware selectors. Only exactly 0 drops the price questions: a
 * paid ad haggles, and a swap (price null) may still want cash — just
 * a giveaway has nothing to negotiate. An unknown price (listing still
 * loading) keeps the full set, so chips never flicker away and back.
 */
export function chatQuickMessages(
  price: number | null | undefined,
): QuickMessage[] {
  return price === 0 ? FREE_QUICK_MESSAGES : CHAT_QUICK_MESSAGES;
}

/** Same rule for the pre-chat popup. */
export function popupQuickMessages(
  price: number | null | undefined,
): QuickMessage[] {
  return price === 0 ? FREE_QUICK_MESSAGES : POPUP_QUICK_MESSAGES;
}
