// A range in the link and in ⌘K (ARCH-25): from, to and at are refs as the server's grammar reads them
// (src/analyze/history/refs.ts REF_PATTERN: a tag, a release name, a SHA or HEAD; history-nav.test.ts checks
// the two agree), and the palette's range intents. Pure. Names carry an hx prefix: the page bundle shares one scope.

/** The server's ref grammar: no "..", no ".lock" end, not a bare date, 1–100 plain characters. */
export const HX_REF = /^(?!.*\.\.)(?!.*\.lock$)(?!\d{4}-\d{2}-\d{2}$)[A-Za-z0-9][A-Za-z0-9._/+-]{0,99}$/;

/** A ref from a link or a typed text: itself when the grammar takes it, else none. */
export const hxRefOf = (v) => (typeof v === "string" && HX_REF.test(v) ? v : null);

/** A typed ref: quotes and backticks around it dropped. */
const hxTyped = (x) => hxRefOf(x.replace(/^[`'"]+|[`'"]+$/g, ""));

/** The range questions, first match wins: [pattern, label(ends), target(ends)]; each end a typed ref. */
const HX_ASKS = [
  [/^compare\s+(\S+)\s+(?:to|with|and)\s+(\S+)$/i, ([p, q]) => `Compare ${p} to ${q}`, ([from, to]) => ({ from, to })],
  [/^(\S+?)\.\.\.?(\S+)$/, ([p, q]) => `Compare ${p} to ${q}`, ([from, to]) => ({ from, to })],
  [/^(?:what\s+(?:has\s+)?changed\s+)?since\s+(\S+)$/i, ([x]) => `Since ${x}`, ([from]) => ({ from, to: "HEAD" })],
  [/^(?:what\s+)?(?!what\s)(\S+)\s+shipped$/i, ([x]) => `What ${x} shipped`, ([to]) => ({ to })],
  [/^play\s+from\s+(\S+)$/i, ([x]) => `Play from ${x}`, ([from]) => ({ from, to: "HEAD" })],
  [/^(?:when\s+(?:did|was)\s+the\s+(?:database\s+)?schema\s+(?:last\s+)?change(?:d)?|last\s+schema\s+change)$/i, () => "When the schema last changed", () => ({ focus: "db:", to: "HEAD" }), "Code › Map › History › Data"],
];

/**
 * ⌘K's range intents: "compare P to Q" (or P..Q), "since X", "what X shipped" and "play from X" open History on
 * the Code tab's Map with those ends, and "when did the schema last change" (2.14) History to HEAD on the Map's
 * `db:` root, whose Data section says (ARCH-38) (the server resolves a release name to its last patch, and one end alone to
 * the default's other); a text whose ends aren't refs asks nothing.
 */
export function rangeIntents(text) {
  const q = String(text).trim().replace(/\?+$/, "").trim();
  for (const [re, label, target, hint = "Code › Map › History"] of HX_ASKS) {
    const m = q.match(re);
    const ends = m ? m.slice(1).map(hxTyped) : [];
    if (m && ends.every(Boolean)) return [{ kind: "intent", label: label(ends), hint, terms: "", target: { view: "code", pic: "map", ...target(ends) } }];
  }
  return [];
}
