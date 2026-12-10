// What the paradigms word the same way: a trend's size, a band's word, how much a verdict needs a
// look, and verdicts tallied in words. Samsara, Google Earth and Hybrid read these instead of
// keeping their own copies. Plain names (no paradigm prefix): the page bundle shares one scope.

/** A trend's size in words: a whole percentage either way round, or "sharply" past 300%. */
export const pctText = (p) => (Math.abs(p) > 3 ? "sharply" : `${Math.round(Math.abs(p) * 100)}%`);

/** A judged band's word. */
export const BAND_WORD = { good: "Good", warn: "Needs a look", bad: "Bad" };

/** How much a verdict needs a look: bad most, then warn and good; unknown (not judged) least. */
export const SEVERITY = { bad: 3, warn: 2, good: 1, unknown: 0 };

/**
 * Verdicts counted in words, in the order of `words`, zeros left out: [[verdict, "2 helping"], …].
 * A word may be a function of the count, to agree with it ("1 needs a look", "2 need a look").
 */
export function tallyOf(verdicts, words) {
  return Object.entries(words)
    .map(([k, w]) => [k, verdicts.filter((v) => v === k).length, w])
    .filter(([, n]) => n)
    .map(([k, n, w]) => [k, `${n} ${typeof w === "function" ? w(n) : w}`]);
}
