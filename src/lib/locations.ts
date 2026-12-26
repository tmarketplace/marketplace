// Ad locations are free text ("City, State") typed by sellers, while catalog
// region names may carry a friendlier parenthetical — the FCT region is
// "FCT (Abuja)" but sellers write "Abuja, FCT". These helpers map between the
// two so homepage deep-links and the /listings?state= filter actually match.

/** Strip a trailing parenthetical: "FCT (Abuja)" -> "FCT". */
export function stateSearchTerm(state: string): string {
  return state.replace(/\s*\([^)]*\)\s*$/, "").trim() || state;
}

/** Every spelling of a region name that may appear in a free-text location. */
export function stateSpellings(state: string): string[] {
  const base = stateSearchTerm(state);
  return base === state ? [state] : [state, base];
}

/**
 * The region a free-text location belongs to, or null if unrecognised
 * (e.g. the malformed seed "Lagos Nigeria" — no comma, so no match).
 */
export function stateFromLocation(
  location: string | null | undefined,
  states: string[],
): string | null {
  const loc = (location ?? "").trim();
  if (!loc) return null;
  for (const s of states) {
    if (stateSpellings(s).some((sp) => loc === sp || loc.endsWith(", " + sp))) {
      return s;
    }
  }
  return null;
}
