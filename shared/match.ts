// Lenient answer matching for artist/title and short text answers (design.md §7) [SC-1]
// Shared by the API (auto-scoring) and tests. No dependencies.

/** Normalise a free-text answer into a comparison key. */
export function normalize(input: string): string {
  let t = (input ?? "").toLowerCase();
  t = t.replace(/æ/g, "ae").replace(/ø/g, "o").replace(/å/g, "a");
  t = t.normalize("NFD").replace(/[̀-ͯ]/g, ""); // strip accents (é → e, ü → u)
  t = t.replace(/\([^)]*\)|\[[^\]]*\]/g, " "); // "(Remastered 2009)", "[Live]"
  t = t.replace(/\s[-–—]\s.*\b(remaster(ed)?|version|live|edit|mix|mono|stereo)\b.*$/, " ");
  t = t.replace(/\b(feat|ft|featuring)\b.*$/, " "); // "feat. Someone"
  t = t.replace(/&/g, " and ");
  t = t.replace(/[^a-z0-9 ]+/g, " "); // punctuation, "!", "/", "'"
  t = t.replace(/\s+/g, " ").trim();
  t = t.replace(/^the /, ""); // "The Beatles" → "beatles"
  return t;
}

/** Compact key: normalised, no spaces ("AC/DC" == "acdc"), "ph" sounds like "f" ("Rudolph" == "Rudolf"). */
export const key = (s: string) => normalize(s).replace(/ /g, "").replace(/ph/g, "f");

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/**
 * True if `guess` is close enough to `correct` (or one of `aliases`).
 * Allowed typos: max(1, ⌊20% of the correct length⌋).
 */
export function isMatch(guess: string, correct: string, aliases: string[] = []): boolean {
  const g = key(guess);
  if (!g) return false;
  for (const target of [correct, ...aliases]) {
    const c = key(target);
    if (!c) continue;
    if (g === c) return true;
    const allowed = Math.max(1, Math.floor(c.length * 0.2));
    if (levenshtein(g, c) <= allowed) return true;
  }
  return false;
}
