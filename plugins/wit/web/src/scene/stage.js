// The Map's stage (UX-22, ARCH-24): an island in the page that live updates can't reset. The Code tab draws it once as
// #code-stage (data-keep); the page is drawn into a <template> and keepMorph puts it in place around the stage, whose
// own content is patched, never replaced, so the stage (and the tree holding keyboard focus) never leaves the page. A
// link change that touches only the stage's own keys redraws the summary that way without showing the view again
// (scStageOnly), and the designs' observers ignore what changes inside the stage (scOutside). rendererFor picks the
// stage's renderer (SVG, canvas or WebGL2) from one table. The DOM helpers use the DOM's own children, attributes and insertBefore; the rest
// is pure. Names carry an sc prefix: the page bundle shares one scope.
import { SVG_MAX_NODES } from "../history/lod.js";

/** The link's keys the stage owns (the playhead among them): a change to only these redraws the summary in place. */
export const SC_STAGE_KEYS = ["sel", "zoom", "colour", "d3", "at"];

/** Whether a link change (two hash states) touched only the stage's own keys, on the Code tab's Map. */
export function scStageOnly(was, now) {
  if (was.view !== "code" || now.view !== "code" || (now.pic ?? "map") !== "map") return false;
  let changed = false;
  for (const k of new Set([...Object.keys(was), ...Object.keys(now)])) {
    if ((was[k] ?? null) === (now[k] ?? null)) continue;
    if (!SC_STAGE_KEYS.includes(k)) return false;
    changed = true;
  }
  return changed;
}

/** Whether a link change (two hash states) moved the playhead (at) alone, on the Code tab's Map: a step, which redraws the Map's figure alone (PERF-8). */
export function scStepOnly(was, now) {
  if (!scStageOnly(was, now)) return false;
  return Object.keys({ ...was, ...now }).every((k) => k === "at" || (was[k] ?? null) === (now[k] ?? null));
}

/** The release the stage draws, for the renderer table's rows. */
export const SC_RELEASE = "2.15";
const scRel = (v) => v.split(".").reduce((n, x) => n * 1000 + Number(x), 0);
/**
 * The renderer table, first match wins: WebGL2 for 3D where the browser has it (2.15, ARCH-43) unless forced
 * colours are on (the 2.5D canvas draws the system's colours and hatches), a canvas for 2.5D or above SVG_MAX_NODES
 * boxes, SVG otherwise. q { mode: "2d" | "3d", boxes, caps { svgMax, webgl2, forced } }.
 */
export const SC_RENDERERS = [
  { renderer: "webgl2", from: "2.15", when: (q) => q.mode === "3d" && !!q.caps.webgl2 && !q.caps.forced },
  { renderer: "canvas", from: "2.12", when: (q) => q.mode === "3d" || q.boxes > q.caps.svgMax },
  { renderer: "svg", from: "2.12", when: () => true },
];
/** The stage's renderer for a mode, a number of boxes and what the browser can draw (caps.svgMax: SVG_MAX_NODES unless given), and its yaw in 90° steps. */
export function rendererFor({ mode = "2d", boxes = 0, caps = {}, yaw = 0 }, release = SC_RELEASE) {
  const q = { mode, boxes, caps: { svgMax: SVG_MAX_NODES, ...caps } };
  const renderer = SC_RENDERERS.find((r) => scRel(r.from) <= scRel(release) && r.when(q)).renderer;
  return { renderer, yaw: mode === "3d" ? scYaw(yaw) : 0 };
}
/** A yaw turned to the nearest of 0, 90, 180 and 270 degrees. */
export const scYaw = (v) => ((((Math.round(Number(v) / 90) || 0) * 90) % 360) + 360) % 360;

/** Whether any of an observer's records is outside the stage (none given: yes), so a design's observer acts on it. */
export const scOutside = (records) => !records?.length || records.some((r) => !(r.target?.nodeType === 3 ? r.target.parentElement : r.target)?.closest?.("[data-keep]"));

/** A node's children, text nodes included. */
const scNodes = (n) => [...n.childNodes];
/** A node's attributes as [name, value]. */
const scAttrs = (n) => [...n.attributes].map((a) => [a.name, a.value]);
/** A node's own text: its text nodes'. */
const scOwnText = (n) => scNodes(n).filter((c) => c.nodeType === 3).map((c) => c.nodeValue).join("");

/** Makes `old`'s attributes `fresh`'s, touching only those that differ. */
function scSyncAttrs(old, fresh) {
  for (const [k, v] of scAttrs(fresh)) if (old.getAttribute(k) !== v) old.setAttribute(k, v);
  for (const [k] of scAttrs(old)) if (fresh.getAttribute(k) === null) old.removeAttribute(k);
}

/**
 * Patches `old` into `fresh` in place: attributes that differ, then the children matched by id or else by place and
 * tag, each patched in turn; one that has no match is added or removed. A matched child stays the same element, so
 * one holding keyboard focus keeps it. A node whose own text differs takes `fresh`'s markup.
 */
export function scMorph(old, fresh) {
  scSyncAttrs(old, fresh);
  if (scOwnText(old) !== scOwnText(fresh)) {
    old.innerHTML = fresh.innerHTML;
    return;
  }
  const kids = [...old.children];
  const byId = new Map(kids.filter((k) => k.id).map((k) => [k.id, k]));
  const used = new Set();
  let i = 0;
  const plan = [...fresh.children].map((f) => {
    const byKey = f.id ? byId.get(f.id) : null;
    while (!f.id && i < kids.length && (used.has(kids[i]) || kids[i].id)) i++;
    const m = f.id ? (byKey?.tagName === f.tagName ? byKey : null) : kids[i]?.tagName === f.tagName ? kids[i++] : null;
    if (m) used.add(m);
    return [m, f];
  });
  for (const k of kids) if (!used.has(k)) k.remove();
  plan.forEach(([m, f], j) => {
    const node = m ?? f;
    const at = old.children[j] ?? null;
    if (at !== node) old.insertBefore(node, at);
    if (m) scMorph(m, f);
  });
}

/**
 * Puts a page drawn into `tpl` (a <template>) into `el`, keeping the element `sel` names (the stage) in the page: the
 * stage's ancestors stay and everything beside them is replaced, as innerHTML would; the stage is patched (scMorph).
 * With no stage on either side, or another one, `el` simply takes the new page. Returns whether the stage was kept.
 */
export function keepMorph(el, tpl, sel) {
  const next = tpl.content;
  const keep = el.querySelector(sel);
  const fresh = next.querySelector(sel);
  const up = (n, top) => {
    const path = [];
    for (let x = n; x !== top; x = x.parentNode) path.unshift(x);
    return path;
  };
  const olds = keep ? up(keep, el) : [];
  const news = fresh ? up(fresh, next) : [];
  if (!keep || !fresh || keep.id !== fresh.id || olds.length !== news.length || olds.some((o, i) => o.tagName !== news[i].tagName)) {
    el.replaceChildren(...scNodes(next));
    return false;
  }
  let po = el;
  let pn = next;
  olds.forEach((o, i) => {
    const n = news[i];
    const kids = scNodes(pn);
    const at = kids.indexOf(n);
    for (const c of scNodes(po)) if (c !== o) c.remove();
    for (const c of kids.slice(0, at)) po.insertBefore(c, o);
    for (const c of kids.slice(at + 1)) po.insertBefore(c, null);
    if (o === keep) scMorph(o, n);
    else scSyncAttrs(o, n);
    po = o;
    pn = n;
  });
  return true;
}
