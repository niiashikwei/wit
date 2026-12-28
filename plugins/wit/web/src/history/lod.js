// What the Map shows at small sizes (ARCH-22), in the layout's units (the Map draws its abstract box at about its
// own size): a cell under `cell` is not drawn (its module counts it, "+k too small (j flagged)"); the selection ring needs
// `ring`; a kind's keyline (2.14), inset 4 a side, `keyline`; a glyph needs `glyph`, and more than one a cell `stack` tall, one per `slot` across; the file's name
// needs `label`, and keeps `labelMin` (three characters and its pad) when glyphs share the cell; a module's family
// count strip shows the leading segments that fit its header beside that least room, `char` a character. SVG draws up
// to SVG_MAX_NODES files. Names carry an hx prefix: the page bundle shares one scope.

/** The smallest sizes, in layout units. */
export const HX_LOD = { cell: 4, ring: 8, keyline: 12, glyph: 13, stack: 28, slot: 16, label: { w: 48, h: 24 }, labelMin: 31, char: 6.5 };
/**
 * The Map's limits (PERF-8): SVG draws up to SVG_MAX_NODES files, a canvas above it (measured by bench:sim -- large:
 * a redraw of 6,000 files fit the tab click's 100 ms, 8,000 did not); 2.5D draws modules only above d3Aggregate boxes.
 */
export const HX_LIMITS = { SVG_MAX_NODES: 6000, d3Aggregate: 3000 };
/** How many files SVG draws before the level goes to a canvas. */
export const SVG_MAX_NODES = HX_LIMITS.SVG_MAX_NODES;

/** What a w × h cell shows: { draw, ring, keyline, glyphs (how many fit), label }. */
export function hxLod(w, h) {
  const side = Math.min(w, h);
  const glyphs = side < HX_LOD.glyph ? 0 : side < HX_LOD.stack ? 1 : Math.floor((w - 2) / HX_LOD.slot);
  return { draw: side >= HX_LOD.cell, ring: side >= HX_LOD.ring, keyline: side >= HX_LOD.keyline, glyphs, label: w >= HX_LOD.label.w && h >= HX_LOD.label.h };
}

/** A strip's leading segments (their words, "TDD 4") that fit `room` units on one line, joined by " · ": whole segments only, "" when none fits. */
export function hxStripShown(words, room) {
  let k = 0;
  while (k < words.length && words.slice(0, k + 1).join(" · ").length * HX_LOD.char <= room) k++;
  return words.slice(0, k).join(" · ");
}
/** The room a module's header of width `w` gives its strip: less its pads and the name's least room. */
export const hxStripRoom = (w) => w - 10 - HX_LOD.labelMin;
