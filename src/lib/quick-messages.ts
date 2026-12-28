/**
 * Tap-to-fill message starters (0024): chips above the chat
 * composer (buyers only, Tony's ask 28 Dec) and in the pre-chat
 * popup. `text` is what lands in the input — label and text match
 * everywhere except "Make an offer", which seeds an amount for the
 * buyer to fill in.
 */

/** The three shown directly above the "Type a message…" input. */
export const CHAT_QUICK_MESSAGES: { label: string; text: string }[] = [
  { label: "Is this still available?", text: "Is this still available?" },
  { label: "Is the price fixed?", text: "Is the price fixed?" },
  { label: "Make an offer", text: "I'd like to make an offer: ₦" },
];

/** The full set in the popup (the thread starters + two more). */
export const POPUP_QUICK_MESSAGES: { label: string; text: string }[] = [
  ...CHAT_QUICK_MESSAGES,
  { label: "What's your lowest price?", text: "What's your lowest price?" },
  { label: "Can I come and see it?", text: "Can I come and see it?" },
];
