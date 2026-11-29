export type Candidate = { id: string; text: string; latitude: number; longitude: number };

const STOP = new Set(["egypt", "مصر", "el", "al", "ال", "street", "st", "governorate", "محافظة", "جمهورية", "العربية"]);
const norm = (v: string) => v.toLocaleLowerCase().normalize("NFKD").replace(/\p{M}/gu, "");
function tokens(v: string): string[] {
  return (norm(v).match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length >= 3 && !STOP.has(w));
}

/**
 * Picks the geocoder result that best matches what the customer typed.
 * Score = share of the typed words (3+ letters, minus filler like "Egypt") found in the result text.
 * Accepts a result at 50% or better; on a tie the provider's order wins (it is already sorted nearest first).
 * Returns null when nothing is a believable match, so the caller can ask the customer instead of guessing.
 */
export function pickAddress(typed: string, candidates: Candidate[]): Candidate | null {
  const want = tokens(typed);
  if (!want.length || !candidates.length) return null;
  let best: Candidate | null = null; let bestScore = 0;
  for (const c of candidates) {
    const hay = norm(c.text);
    const score = want.filter((w) => hay.includes(w)).length / want.length;
    if (score > bestScore) { best = c; bestScore = score; }
  }
  if (bestScore >= 0.5) return best;
  // Cross-script case: the customer typed Latin letters but the map data only has Arabic names
  // (or the reverse). Words cannot match across scripts, so trust the provider's own ranking
  // and take its first (nearest) result. The field then shows that address so the customer can see it.
  const latin = /[a-z]/i; const arabic = /[\u0600-\u06FF]/;
  const typedLatin = latin.test(typed) && !arabic.test(typed);
  const typedArabic = arabic.test(typed) && !latin.test(typed);
  const sameScriptAvailable = candidates.some((c) => (typedLatin ? latin.test(c.text) : typedArabic ? arabic.test(c.text) : true));
  return !sameScriptAvailable ? candidates[0]! : null;
}
