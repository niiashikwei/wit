// The Map's gestures (UX-23, UX-25, ARCH-23): one pure reducer from what the page heard (a click, a key, a wheel,
// a pinch, a one-finger pan, the zoom control) to what the Map does: select an item, drill into it, go up a level,
// move the camera, or leave the event to the browser (a new tab, the page's own scroll). The camera is a scale and
// the point at the view's middle, in the layout's abstract box; it is clamped to 1× to 8× and to the box, kept in
// the link as zoom=, and decides the touch rule. Also each node's stable id. The shell only wires events to it.
// Names carry an hx prefix: the page bundle shares one scope.
import { HX_BOX } from "./layout.js";

/** The zoom's bounds, and the step of +, − and the zoom control. */
export const HX_ZOOM = { min: 1, max: 8, step: 2 };
/** The camera at 1×: the whole box. */
export const HX_FIT = Object.freeze({ scale: 1, x: HX_BOX.w / 2, y: HX_BOX.h / 2 });
/** The wheel's deltaY that doubles the scale. */
const HX_WHEEL = 400;

/** A camera kept within the zoom's bounds and the box: the view never leaves the box. */
function hxClamp(c) {
  const scale = Math.min(HX_ZOOM.max, Math.max(HX_ZOOM.min, c.scale));
  const hw = HX_BOX.w / scale / 2, hh = HX_BOX.h / scale / 2;
  return { scale, x: Math.min(HX_BOX.w - hw, Math.max(hw, c.x)), y: Math.min(HX_BOX.h - hh, Math.max(hh, c.y)) };
}

/** The part of the box a camera shows: { x, y, w, h } in the box's units. */
export function hxViewBox(c) {
  const w = HX_BOX.w / c.scale, h = HX_BOX.h / c.scale;
  return { x: c.x - w / 2, y: c.y - h / 2, w, h };
}

/** The camera zoomed by `factor` about `at` (a point in the box; the view's middle when none), which stays where it is in the view. */
function hxZoomBy(c, factor, at) {
  const p = at ?? { x: c.x, y: c.y };
  const scale = Math.min(HX_ZOOM.max, Math.max(HX_ZOOM.min, c.scale * factor));
  const k = c.scale / scale;
  return hxClamp({ scale, x: p.x + (c.x - p.x) * k, y: p.y + (c.y - p.y) * k });
}

/** One finger's touch: the page's (it scrolls) at 1×, the Map's (it pans) above. */
export const hxTouchAction = (c) => (c.scale > 1 ? "none" : "pan-y");

/** The camera as the link keeps it (zoom=scale_x_y), or null at 1×. */
export const hxZoomParam = (c) => (c.scale > 1 ? `${+c.scale.toFixed(2)}_${Math.round(c.x)}_${Math.round(c.y)}` : null);
/** The camera a link's zoom= names: Fit for none or a bad value, else clamped. */
export function hxCameraOf(v) {
  const m = /^(\d+(?:\.\d+)?)_(\d+(?:\.\d+)?)_(\d+(?:\.\d+)?)$/.exec(v ?? "");
  return m ? hxClamp({ scale: Number(m[1]), x: Number(m[2]), y: Number(m[3]) }) : HX_FIT;
}

/** A node's id in the tree, stable for its path (FNV-1a, base 36): the same path always the same id. */
export function hxNodeId(path) {
  let h = 0x811c9dc5;
  for (const ch of path) h = Math.imul(h ^ ch.codePointAt(0), 0x01000193) >>> 0;
  return `sc-n-${h.toString(36)}`;
}

/** The item a key moves to from `active` among the items a filter keeps, in their (Hilbert) order; null when it stays. */
function hxMove(items, active, key) {
  const kept = items.filter((i) => !i.skip).map((i) => i.focus);
  if (!kept.length) return null;
  const at = kept.indexOf(active);
  const to = key === "Home" ? 0 : key === "End" ? kept.length - 1 : at < 0 ? 0 : at + (key === "ArrowDown" ? 1 : -1);
  return to === at || to < 0 || to >= kept.length ? null : kept[to];
}

/**
 * The tree's keys (UX-23), one table: each row's keys and what each does (move, drill, up, the zoom's steps, 2.5D's
 * toggle and turns), and the words the hint under the Map says them in; d3 rows only where there is 3D (ARCH-24).
 */
export const HX_KEY_TABLE = [
  { keys: { ArrowUp: "move", ArrowDown: "move", Home: "move", End: "move" }, words: "Up, Down, Home and End move through the map" },
  { keys: { Enter: "drill", ArrowRight: "drill" }, words: "Enter or Right opens the item" },
  { keys: { Backspace: "up", ArrowLeft: "up" }, words: "Backspace or Left goes up a level" },
  { keys: { "+": "in", "=": "in", "-": "out" }, words: "+ or = zooms in and − out" },
  { keys: { 3: "d3", q: "left", e: "right" }, words: "3 tilts the map to 3D, where q and e turn it", d3: true },
];
const HX_KEYS = Object.assign({}, ...HX_KEY_TABLE.map((r) => r.keys));
/** The hint under the Map: the key table's words, then the wheel's and the pinch's; o.d3 says whether this level has 3D. */
export const hxKeyHint = (o) => `${HX_KEY_TABLE.filter((r) => o.d3 || !r.d3).map((r) => r.words).join("; ")}. Use ⌘ or Ctrl + scroll, or pinch, to zoom.`;

/**
 * The level's items in the tree's order, as hxGesture reads them: on a canvas its scene's boxes (the whole level,
 * a filtered one skipped); in SVG the drawn items ({ focus, skip, pos, link? }) by their position.
 */
export function hxItems(scene, nodes) {
  if (scene) return scene.boxes.map((b) => ({ focus: b.key, skip: !!b.dim }));
  return [...nodes].sort((a, b) => a.pos - b.pos).map(({ pos, ...i }) => i);
}

/** 2.5D turned a quarter left or right from a yaw ("0", "90", "180" or "270"), as the link keeps it. */
const hxTurn = (yaw, dir) => String((Number(yaw) + (dir === "left" ? 270 : 90)) % 360);

/** The middle of two points. */
const hxMid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const hxDist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * What the Map does with an event: { st, act }. st { active (an item's focus or null), sel (the selected item, or
 * null), focus (the level's), parent (its parent's focus, "" the top folder, null at the system), camera, d3 (2.5D's
 * yaw or null) }; ctx { items: [{ focus, skip, link? }] in the Map's order, link the focus a drill opens when it
 * isn't the item's own }. An event: { type: "click", item, button, meta, ctrl, shift } | { type: "key", key, meta,
 * ctrl, alt } | { type: "wheel", deltaY, meta, ctrl, at } | { type: "pinch", ratio, at } | { type: "pan", dx, dy } |
 * { type: "touch", from, to, other } (a pointer moved from → to with `other` down, or null; box units) | { type:
 * "centre", at } (the mini-map) | { type: "zoom", to: "in" | "out" | "fit" } | { type: "d3" } (the 3D button) | {
 * type: "yaw", dir: "left" | "right" }. act: null (the browser's, as if unheard), { native: true } (leave it to the
 * browser: a new tab), { select }, { drill: { focus, sel } } and { up: { focus, sel } } (the link to push), {
 * camera, prevent: true } or { d3 } (2.5D's yaw, or null for 2D). A click selects, and drills only on the selected
 * item; a drill into the level's own focus and up from the system are nothing; 2.5D has no camera of its own.
 */
export function hxGesture(st, ev, ctx) {
  const none = { st, act: null };
  const cam = (camera) => (st.d3 == null ? { st: { ...st, camera }, act: { camera, prevent: true } } : none);
  const select = (item) => ({ st: { ...st, active: item, sel: item }, act: { select: item } });
  const drill = (item) => {
    const link = ctx.items.find((i) => i.focus === item)?.link ?? item;
    return link === st.focus ? none : { st: { ...st, active: item }, act: { drill: { focus: link, sel: link === item ? null : item } } };
  };
  if (ev.type === "click") {
    if (ev.meta || ev.ctrl || ev.shift || ev.button === 1) return { st, act: { native: true } };
    if (!ev.item) return none;
    return ev.item === st.sel ? drill(ev.item) : select(ev.item);
  }
  if (ev.type === "key") {
    const kind = ev.meta || ev.ctrl || ev.alt ? undefined : HX_KEYS[ev.key];
    if (kind === "move") {
      const to = hxMove(ctx.items, st.active, ev.key);
      return to ? select(to) : none;
    }
    if (kind === "drill") {
      const item = ctx.items.some((i) => i.focus === st.active) ? st.active : ctx.items[0]?.focus;
      return item ? drill(item) : none;
    }
    if (kind === "up") return st.parent == null ? none : { st, act: { up: { focus: st.parent || null, sel: st.focus } } };
    if (kind === "d3") return hxGesture(st, { type: "d3" }, ctx);
    if (kind === "left" || kind === "right") return hxGesture(st, { type: "yaw", dir: kind }, ctx);
    if (kind) return hxGesture(st, { type: "zoom", to: kind }, ctx);
    return none;
  }
  // 2.5D (ARCH-24): the toggle opens it at yaw 0 or closes it; a turn is a quarter, only in 3D.
  if (ev.type === "d3") return { st, act: { d3: st.d3 == null ? "0" : null } };
  if (ev.type === "yaw") return st.d3 == null ? none : { st, act: { d3: hxTurn(st.d3, ev.dir) } };
  if (ev.type === "wheel") return ev.meta || ev.ctrl ? cam(hxZoomBy(st.camera, 2 ** (-ev.deltaY / HX_WHEEL), ev.at)) : none;
  if (ev.type === "pinch") return cam(hxZoomBy(st.camera, ev.ratio, ev.at));
  if (ev.type === "touch") return ev.other ? hxGesture(st, { type: "pinch", ratio: hxDist(ev.to, ev.other) / hxDist(ev.from, ev.other), at: hxMid(ev.to, ev.other) }, ctx) : hxGesture(st, { type: "pan", dx: ev.to.x - ev.from.x, dy: ev.to.y - ev.from.y }, ctx);
  if (ev.type === "pan") return st.camera.scale > 1 ? cam(hxClamp({ ...st.camera, x: st.camera.x - ev.dx, y: st.camera.y - ev.dy })) : none;
  if (ev.type === "centre") return st.camera.scale > 1 ? cam(hxClamp({ ...st.camera, x: ev.at.x, y: ev.at.y })) : none;
  if (ev.type === "zoom") {
    if (ev.to === "fit") return cam(HX_FIT);
    if (ev.to === "in" || ev.to === "out") return cam(hxZoomBy(st.camera, ev.to === "in" ? HX_ZOOM.step : 1 / HX_ZOOM.step));
  }
  return none;
}
