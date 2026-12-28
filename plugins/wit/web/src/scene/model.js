// The stage's model (ARCH-24, UX-22): what the page keeps of the Map out of its HTML. A canvas's scene (every box of a
// level, 20,000 files at xl) is held here under the key the canvas names (data-scene-id), so a redraw neither writes it
// into an attribute nor parses it back (PERF-8's step); the Map's figure names its drawing the same way (data-fig), so a
// step draws that figure again alone (view.js cvStepFigure). The page shows one Map, so each key holds the last one
// drawn, and the HTML stays the same bytes for the same Map. Names carry an sc prefix: the page bundle shares one scope.

/** The keys the Map's drawings are held under: its canvas's scene and its figure. */
export const SC_MAP_SCENE = "map-scene";
export const SC_MAP_FIGURE = "map-figure";
const scValues = new Map();

/** Holds `value` under `key`, in place of what it held, and gives the key back for the element that names it. */
export function scHold(key, value) {
  scValues.set(key, value);
  return key;
}

/** What `key` holds: null for a key nothing was held under. */
export const scHeldOf = (key) => scValues.get(key) ?? null;

/** A canvas's scene, by the key it names (null when it names none). */
export const scSceneOf = (canvas) => scHeldOf(canvas?.getAttribute("data-scene-id"));
