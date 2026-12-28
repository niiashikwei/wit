// The Map's glyphs (ARCH-22): one shared SVG set, drawn in a 12-unit square and scaled to size. A family is a
// letter shape (S single responsibility, L Liskov substitution, I interface segregation, D coupling and layering, T test-first; drawn as paths, never text, so a
// cell's visible text is only its name) or a small line drawing (a cycle's arrow, a complexity zigzag, a
// hotspot's flame, temporal coupling's two rings), and History's check for a flag fixed in the range. Filled (sc-obs) is observed,
// hollow (sc-lik) is likely; the page's CSS colours them, so forced colours and every design restyle them
// without a second set. Never emoji. Names carry an sc prefix: the page bundle shares one scope.

/** Each family's glyph: the paths of its drawing (12 × 12), and the letter it shows when it is one. */
export const SC_GLYPHS = {
  solid: { letter: "S", d: ["M8.4 3.7C7.9 3 7.1 2.6 6 2.6c-1.4 0-2.4.7-2.4 1.7 0 2.4 5 1.2 5 3.7 0 1-1 1.8-2.6 1.8-1.1 0-2-.4-2.6-1.1"] },
  "solid-l": { letter: "L", d: ["M4.2 2.6v6.8h4.2"] },
  "solid-i": { letter: "I", d: ["M6 2.6v6.8", "M4.2 2.6h3.6M4.2 9.4h3.6"] },
  coupling: { letter: "D", d: ["M3.6 2.6v6.8h1.9a3.4 3.4 0 0 0 0-6.8z"] },
  cycles: { d: ["M9.6 4.4A4 4 0 1 0 10 7", "M10 1.8v2.8H7.2"] },
  complexity: { d: ["M1.5 8.5l2.5-5 2.5 5 2.5-5 1.5 3"] },
  hotspot: { d: ["M6 1.4c.6 2 2.9 3 2.9 5.6a2.9 2.9 0 0 1-5.8 0c0-1.3.7-2.1 1.3-2.7.2 1 .7 1.5 1.2 1.6C5.8 4.6 5.7 3 6 1.4z"] },
  tdd: { letter: "T", d: ["M3 2.8h6M6 2.8v6.6"] },
  temporal: { d: ["M1.8 6a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0-4.8 0", "M5.4 6a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0-4.8 0"] },
  /** Not a family: History's check, a flag fixed in the range (the legend's Fixed · n). */
  fixed: { d: ["M2.6 6.2l2.4 2.5 4.4-5.2"] },
};

/** A family's glyph at (x, y), `size` units square: filled when observed, hollow when likely, slashed when muted; "" for a family it doesn't know. */
export function scGlyph(family, observed, x, y, size, muted = false) {
  const g = SC_GLYPHS[family];
  if (!g) return "";
  const inner = g.d.map((d) => `<path d="${d}"/>`).join("");
  // A muted flag (ARCH-31): the box outlined, with a slash across it.
  const slash = muted ? '<path class="sc-slash" d="M1.5 10.5L10.5 1.5"/>' : "";
  return `<g class="sc-g sc-g-${family} ${observed ? "sc-obs" : "sc-lik"}${muted ? " sc-muted" : ""}" transform="translate(${x} ${y})" aria-hidden="true"><g transform="scale(${+(size / 12).toFixed(3)})"><rect class="sc-box" x="0.75" y="0.75" width="10.5" height="10.5" rx="2.5"/>${inner}${slash}</g></g>`;
}
