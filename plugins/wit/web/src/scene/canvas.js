// The Map's canvas (ARCH-24): the same boxes the SVG draws, on a 2D context, for a level above SVG_MAX_NODES files and
// for 2.5D. Colours come from the design's CSS tokens (scPalette reads them through an injected css(token)), so a
// theme or design change redraws in its colours. 2D draws the layout's box through the camera; 2.5D draws each file as
// a building as tall as its complexity, the ground turned in 90° steps (yaw) and seen from above at 30°, back to
// front, with the buildings in front of the selection faded (x-ray). In History (ARCH-29) a file's change in (A,
// playhead] is its outline (SC_OUTLINE, the SVG's own strokes), a new flag its "+" pip and the last step its corner
// tick; in 2.5D on the roof, and a file not there at the playhead (removed, or not yet added) lies flat and faded.
// scHit reads a point back to the box or building under it. Pure but for the context it draws on. Names carry an sc
// prefix: the page bundle shares one scope.
import { HX_BOX } from "../history/layout.js";
import { HX_LOD, hxStripRoom, hxStripShown } from "../history/lod.js";
import { HX_KINDS } from "../history/legend.js";
import { hxViewBox } from "../history/gestures.js";
import { scYaw } from "./stage.js";
import { CITY_TALL, cityAt, cityFit, cityTurn } from "./project.js";

/** Each class and part the canvas draws, and the CSS token its colour is (as the SVG's CSS colours them). */
export const SC_TOKENS = {
  ...Object.fromEntries([0, 1, 2, 3, 4].map((i) => [`hx-s${i}`, `--cv-heat-${i}`])),
  "hx-none": "--cv-heat-none",
  "hx-w0": "--cv-heat-none",
  ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((i) => [`hx-w${i}`, `--s${i}`])),
  "hx-wx": "--muted",
  mod: "--cv-node",
  edge: "--cv-edge",
  line: "--surface",
  sel: "--new",
  ink: "--cv-node-ink",
  // History: a change's outline (changed and removed in ink, not yet added muted), the pip and tick, and the pip's cross.
  chg: "--ink",
  later: "--muted",
  pip: "--new",
  pipInk: "--surface",
};
/**
 * History's outline for a file's change, by its legend class (legend.js HX_CHANGES' outline): its colour's token key,
 * width in layout units, dash, the share of its fill drawn (a ghost's footprint is faint) and whether the file isn't there
 * at the playhead (flat: lying flat in 2.5D), as shell.html's
 * `.hx-cell.hx-chg`, `.hx-gone` and `.hx-later` rules draw it in SVG.
 */
export const SC_OUTLINE = {
  "hx-chg": { token: "chg", width: 2, dash: [], fill: 1 },
  "hx-gone": { token: "chg", width: 1.5, dash: [5, 3], fill: 0.35, flat: true },
  "hx-later": { token: "later", width: 1.5, dash: [1.5, 3], fill: 0.2, flat: true },
};
/** A file whose outline says it isn't there at the playhead: drawn flat in 2.5D. */
const scGhost = (b) => !!SC_OUTLINE[b.change]?.flat;
/** The share of a box's fill drawn: its outline's (a ghost's is faint), else all. */
const scFillShare = (b) => SC_OUTLINE[b.change]?.fill ?? 1;
/** The pip's side and the smallest box that has room for it (a ring's, lod.js). */
const SC_PIP = 7;
/** A filtered box's opacity, as the SVG's; a building in front of the selection, in x-ray. */
export const SC_DIM = 0.15;
export const SC_XRAY = 0.25;
/** The complexity that reaches the tallest building (CITY_TALL layout units). */
const SC_TALL_AT = 40;

/** The colours a draw uses: each token read once through css(token); one the page lacks is grey. */
export const scPalette = (css) => Object.fromEntries(Object.entries(SC_TOKENS).map(([k, t]) => [k, css(t).trim() || "#888888"]));

/**
 * Under forced colours (ARCH-22): each severity's hatch spacing in layout units (0: plain), denser is worse, and Who
 * wrote it's per product slot (hx-w1…) [angle, spacing], no two alike. The SVG's patterns (code/map.js) are made from
 * these, so a severity's cell looks the same in either renderer.
 */
export const SC_HATCH = [0, 8, 5.5, 3.5, 2.2];
export const SC_WHO_HATCH = [[0, 4], [90, 4], [45, 4], [135, 4], [0, 8], [90, 8], [45, 8]];
/** Each class's hatch under forced colours, [angle, spacing, crossed], as the SVG's patterns draw it; null for plain. */
export const SC_FORCED_HATCH = {
  ...Object.fromEntries(SC_HATCH.map((gap, i) => [`hx-s${i}`, gap ? [45, gap] : null])),
  "hx-w0": null,
  ...Object.fromEntries(SC_WHO_HATCH.map((h, i) => [`hx-w${i + 1}`, h])),
  "hx-wx": [0, 6, true],
  "hx-none": [45, 6],
};
/** The forced palette from the system's colours (sys { canvas, text, highlight }, resolved): every fill Canvas, every line CanvasText, the selection Highlight. */
export const scForcedPalette = (sys) => ({ ...Object.fromEntries(Object.keys(SC_TOKENS).map((k) => [k, sys.canvas])), edge: sys.text, line: sys.text, ink: sys.text, sel: sys.highlight, chg: sys.text, later: sys.text, pip: sys.text, pipInk: sys.canvas, forced: true });

/** A building's height for a complexity: fixed, 6 units up to CITY_TALL at SC_TALL_AT and over; 2 when not measured. */
export const scHeight = (c) => (c == null ? 2 : 6 + Math.round(((CITY_TALL - 6) * Math.min(1, c / SC_TALL_AT)) * 10) / 10);

/** A box's fill: a module's own colour, else its class's (Low's when the class is unknown). */
export const scFill = (b, pal) => (b.kind === "module" ? pal.mod : (pal[b.tone] ?? pal["hx-s0"]));

/**
 * A box's hatch lines, [angle, spacing, crossed] as an SVG pattern's: lines `spacing` apart turned by the angle from
 * upright, from the box's origin (as userSpaceOnUse), across the box; crossed adds the lines a quarter turn on. Each
 * line is its two ends in layout units.
 */
function scHatchLines(b, [angle, gap, crossed]) {
  const out = [];
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2, r = Math.hypot(b.w, b.h) / 2;
  for (const deg of crossed ? [angle, angle + 90] : [angle]) {
    const a = (deg * Math.PI) / 180;
    // n across the lines, d along them.
    const [nx, ny, dx, dy] = [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a)];
    const mid = cx * nx + cy * ny, along = cx * dx + cy * dy;
    for (let k = Math.floor((mid - r) / gap); k * gap <= mid + r; k++) {
      out.push([[nx * k * gap + dx * (along - r), ny * k * gap + dy * (along - r)], [nx * k * gap + dx * (along + r), ny * k * gap + dy * (along + r)]]);
    }
  }
  return out;
}

/** Strokes hatch lines (each two points, in the context's units) inside a clip `path(ctx)` draws, in the palette's edge colour, `lw` wide. */
function scHatch(ctx, path, lines, pal, lw) {
  ctx.save();
  ctx.beginPath();
  path(ctx);
  ctx.clip();
  ctx.beginPath();
  for (const [[x0, y0], [x1, y1]] of lines) {
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
  }
  ctx.strokeStyle = pal.edge;
  ctx.lineWidth = lw;
  ctx.stroke();
  ctx.restore();
}

/** A polygon's outline as the context's current path, unclosed (a clip closes it). */
const scPoly = (pts) => (ctx) => pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));

/**
 * A module's family count strip (ARCH-22; box.strip, its segments' words): the leading segments that fit `room`
 * units, written in the module's ink at (x, y) in the context's units, `unit` of them a layout unit.
 */
function scStrip(ctx, b, pal, room, [x, y], align, unit) {
  const text = b.strip ? hxStripShown(b.strip, room) : "";
  if (!text) return;
  ctx.fillStyle = pal.ink;
  ctx.font = `600 ${+(11 * unit).toFixed(2)}px ui-monospace, monospace`;
  ctx.textAlign = align;
  ctx.textBaseline = "alphabetic";
  ctx.fillText(text, x, y);
}

/** The camera's view of the box at a canvas size: its view box and pixels per unit. */
function scView(scene, size) {
  const v = hxViewBox(scene.camera);
  return { v, k: size.w / v.w };
}

/** 2D: modules under files, each filled with its token, filtered ones faded, unmeasured ones hatched, the selection ringed. */
function scDraw2d(ctx, scene, pal, size) {
  const { v, k } = scView(scene, size);
  ctx.setTransform(k, 0, 0, k, -v.x * k || 0, -v.y * k || 0);
  ctx.clearRect(v.x, v.y, v.w, v.h);
  const order = [...scene.boxes.filter((b) => b.kind === "module"), ...scene.boxes.filter((b) => b.kind !== "module")];
  for (const b of order) {
    ctx.globalAlpha = (b.dim ? SC_DIM : 1) * scFillShare(b);
    ctx.fillStyle = scFill(b, pal);
    ctx.fillRect(b.x, b.y, b.w, b.h);
    ctx.globalAlpha = b.dim ? SC_DIM : 1;
    // Not measured is hatched always; under forced colours each class is its pattern's hatch.
    const hatch = pal.forced ? (SC_FORCED_HATCH[b.tone] ?? null) : b.tone === "hx-none" ? SC_FORCED_HATCH["hx-none"] : null;
    if (hatch) scHatch(ctx, (c) => c.rect(b.x, b.y, b.w, b.h), scHatchLines(b, hatch), pal, 1.2 / k);
    ctx.strokeStyle = b.kind === "module" ? pal.edge : pal.line;
    ctx.lineWidth = 1 / k;
    ctx.strokeRect(b.x, b.y, b.w, b.h);
    scMarks2d(ctx, b, pal);
  }
  ctx.globalAlpha = 1;
  // A module's strip in its header, at its right end, beside the name's least room (as the SVG draws it).
  for (const b of scene.boxes) if (b.kind === "module" && b.h >= HX_LOD.label.h) scStrip(ctx, b, pal, hxStripRoom(b.w), [b.x + b.w - 5, b.y + 13], "right", 1);
  const sel = scene.boxes.find((b) => b.key === scene.sel);
  if (sel) {
    ctx.strokeStyle = pal.sel;
    ctx.lineWidth = pal.forced ? 3 : 2.5;
    ctx.strokeRect(sel.x + 2.5, sel.y + 2.5, Math.max(0, sel.w - 5), Math.max(0, sel.h - 5));
  }
  return { xray: 0 };
}

/** Strokes a path: the outline of a change, in its colour, width and dash (then the dash cleared). */
function scOutline(ctx, pal, change, path) {
  const o = SC_OUTLINE[change];
  ctx.strokeStyle = pal[o.token];
  ctx.lineWidth = o.width;
  ctx.setLineDash(o.dash);
  path();
  ctx.stroke();
  ctx.setLineDash([]);
}

/** The "+" pip: a square in the pip's colour with its cross, its top-left corner at (x, y), `s` units a side. */
function scPip(ctx, pal, x, y, s) {
  ctx.fillStyle = pal.pip;
  ctx.fillRect(x, y, s, s);
  ctx.strokeStyle = pal.pipInk;
  ctx.lineWidth = s / 5;
  ctx.beginPath();
  ctx.moveTo(x + s * 0.2, y + s / 2);
  ctx.lineTo(x + s * 0.8, y + s / 2);
  ctx.moveTo(x + s / 2, y + s * 0.2);
  ctx.lineTo(x + s / 2, y + s * 0.8);
  ctx.stroke();
}

/** The corner tick of a file the last step touched: a triangle `k` units a side whose right angle is at (x, y). */
function scTick(ctx, pal, x, y, k) {
  ctx.fillStyle = pal.pip;
  ctx.beginPath();
  ctx.moveTo(x, y - k);
  ctx.lineTo(x, y);
  ctx.lineTo(x - k, y);
  ctx.closePath();
  ctx.fill();
}

/** 2D: a kind's keyline (ARCH-36), as the SVG's cell has it: 1 unit wide in ink, inset 4, in the kind's dash, where it fits. */
function scKeyline(ctx, b, pal) {
  const kind = HX_KINDS.find((k) => k.id === b.keyline);
  if (!kind || b.w < HX_LOD.keyline || b.h < HX_LOD.keyline) return;
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 1;
  ctx.setLineDash(kind.dash.split(" ").map(Number));
  ctx.strokeRect(b.x + 4.5, b.y + 4.5, b.w - 9, b.h - 9);
  ctx.setLineDash([]);
}

/** 2D: a file's History marks, as the SVG's cell has them: its kind's keyline, its change's outline, its pip (where a ring fits) and its tick. */
function scMarks2d(ctx, b, pal) {
  if (b.keyline) scKeyline(ctx, b, pal);
  if (b.change) scOutline(ctx, pal, b.change, () => { ctx.beginPath(); ctx.rect(b.x + 0.5, b.y + 0.5, Math.max(0, b.w - 1), Math.max(0, b.h - 1)); });
  if (b.pip && b.w >= HX_LOD.ring && b.h >= HX_LOD.ring) scPip(ctx, pal, b.x + 2, b.y + 2, SC_PIP);
  if (b.touched) scTick(ctx, pal, b.x + b.w - 1, b.y + b.h - 1, Math.min(8, b.w / 3, b.h / 3));
}

/** The fit of the whole box into the canvas (the shared projection, scene/project.js), each point rounded to the hundredth. */
function scFit(yaw, size) {
  const fit = cityFit(yaw, size);
  return (rx, ry, z) => fit(rx, ry, z).map((v) => +v.toFixed(2));
}

/** The bounds of a set of points. */
const scBounds = (pts) => ({ x0: Math.min(...pts.map((p) => p[0])), x1: Math.max(...pts.map((p) => p[0])), y0: Math.min(...pts.map((p) => p[1])), y1: Math.max(...pts.map((p) => p[1])) });
const scOverlap = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/**
 * 2.5D: each box as seen, back to front: { key, kind, roof, sides (two quads, the faces toward the viewer), depth,
 * alpha, fill (its class) }. A box with no height (`z`) is a module's plate, flat and drawn first; a building's alpha
 * is SC_DIM when filtered, SC_XRAY when it stands in front of the selection and covers it, else 1.
 */
export function scIso(scene, size) {
  const yaw = scYaw(scene.yaw);
  const at = scFit(yaw, size);
  const out = scene.boxes.map((b) => {
    const turned = [[b.x, b.y], [b.x + b.w, b.y + b.h]].map(([x, y]) => cityTurn(x, y, yaw));
    const [rx0, rx1] = [Math.min(turned[0][0], turned[1][0]), Math.max(turned[0][0], turned[1][0])];
    const [ry0, ry1] = [Math.min(turned[0][1], turned[1][1]), Math.max(turned[0][1], turned[1][1])];
    // A file not there at the playhead lies flat: a footprint, never a building.
    const z = scGhost(b) ? 0 : (b.z ?? 0);
    const roof = [at(rx0, ry0, z), at(rx1, ry0, z), at(rx1, ry1, z), at(rx0, ry1, z)];
    const sides = [[at(rx0, ry1, 0), at(rx1, ry1, 0), at(rx1, ry1, z), at(rx0, ry1, z)], [at(rx1, ry0, 0), at(rx1, ry1, 0), at(rx1, ry1, z), at(rx1, ry0, z)]];
    const marks = Object.fromEntries(["change", "pip", "touched"].filter((m) => b[m]).map((m) => [m, b[m]]));
    return { key: b.key, kind: b.kind, tone: b.tone, strip: b.strip, ...marks, roof, sides, depth: b.z == null ? -Infinity : (rx0 + rx1 + ry0 + ry1) / 2, dim: !!b.dim, plate: b.z == null, share: scFillShare(b) };
  });
  out.sort((a, b) => a.depth - b.depth);
  const sel = out.find((b) => b.key === scene.sel && !b.plate);
  const selBox = sel && scBounds([...sel.roof, ...sel.sides.flat()]);
  return out.map(({ dim, plate, share, ...b }) => {
    const xray = !!sel && !plate && share === 1 && b.depth > sel.depth && scOverlap(scBounds([...b.roof, ...b.sides.flat()]), selBox);
    return { ...b, alpha: (dim ? SC_DIM : xray ? SC_XRAY : 1) * share };
  });
}

/** How many of a 2.5D drawing's buildings are in x-ray. */
const scXrayOf = (iso) => iso.filter((b) => b.alpha === SC_XRAY).length;
/** How many buildings 2.5D fades in front of the selection, without drawing (the stage says it). */
export const scXray = (scene, size) => scXrayOf(scIso(scene, size));

/** A side's shade: black over its fill at this share of the building's alpha (as brightness 0.82 and 0.68 would, without a filter). */
const SC_SHADE = [0.18, 0.32];

/** Fills one face in the context's fill, then, for a side, black over it at `shade` of the building's `alpha`; then its edge. */
function scFace(ctx, pts, alpha, shade = 0) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (const [x, y] of pts.slice(1)) ctx.lineTo(x, y);
  ctx.closePath();
  ctx.globalAlpha = alpha;
  ctx.fill();
  if (shade) {
    const fill = ctx.fillStyle;
    ctx.fillStyle = "#000000";
    ctx.globalAlpha = +(alpha * shade).toFixed(4);
    ctx.fill();
    ctx.fillStyle = fill;
    ctx.globalAlpha = alpha;
  }
  ctx.stroke();
}

/** 2.5D: a building's History marks on its roof: the change's outline round it, the pip at its back corner and the tick at its front one. */
function scMarks3d(ctx, b, pal) {
  if (b.change) scOutline(ctx, pal, b.change, () => {
    ctx.beginPath();
    b.roof.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  });
  const r = scBounds(b.roof);
  if (b.pip) scPip(ctx, pal, (r.x0 + r.x1) / 2 - SC_PIP / 2, r.y0 + 1, SC_PIP);
  if (b.touched) scTick(ctx, pal, (r.x0 + r.x1) / 2 + 4, r.y1 - 1, 6);
}

/** A module's strip on its roof, centred, within half the roof's width so it stays inside the diamond; drawn over the buildings. */
function scRoofStrips(ctx, iso, pal, size) {
  const unit = size.w / HX_BOX.w;
  for (const b of iso) {
    if (b.kind !== "module") continue;
    const r = scBounds(b.roof);
    scStrip(ctx, b, pal, (r.x1 - r.x0) / 2 / unit, [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2], "center", unit);
  }
}

/** The 3D scene's strips alone, on a cleared canvas, where the 2.5D canvas writes them: the WebGL2 city's overlay (ARCH-22, ARCH-43). */
export function scStrips(ctx, scene, pal, size) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, size.w, size.h);
  scRoofStrips(ctx, scIso(scene, size), pal, size);
}

/**
 * 2.5D: the buildings back to front, sides shaded, the selection's roof ringed; says how many it faded in x-ray.
 * The sides are shaded by a black overlay, not the context's filter, which Chrome rasters too slowly for a city.
 */
function scDraw3d(ctx, scene, pal, size) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, size.w, size.h);
  const iso = scIso(scene, size);
  // Under forced colours a roof is its class's hatch (as 2D draws it), in the layout's units carried onto the roof.
  const at = cityAt(scYaw(scene.yaw), size);
  const boxOf = new Map(scene.boxes.map((b) => [b.key, b]));
  ctx.strokeStyle = pal.line;
  ctx.lineWidth = 0.5;
  for (const b of iso) {
    ctx.fillStyle = scFill(b, pal);
    scFace(ctx, b.sides[0], b.alpha, SC_SHADE[0]);
    scFace(ctx, b.sides[1], b.alpha, SC_SHADE[1]);
    scFace(ctx, b.roof, b.alpha);
    const hatch = pal.forced ? SC_FORCED_HATCH[b.tone] : null;
    if (hatch) {
      const box = boxOf.get(b.key);
      const lines = scHatchLines(box, hatch).map((l) => l.map(([x, y]) => at(x, y, box.z)));
      scHatch(ctx, scPoly(b.roof), lines, pal, 1.2);
    }
    scMarks3d(ctx, b, pal);
    ctx.strokeStyle = pal.line;
    ctx.lineWidth = 0.5;
  }
  ctx.globalAlpha = 1;
  scRoofStrips(ctx, iso, pal, size);
  const sel = iso.find((b) => b.key === scene.sel);
  if (sel) {
    ctx.strokeStyle = pal.sel;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    sel.roof.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.stroke();
  }
  return { xray: scXrayOf(iso) };
}

/**
 * Draws a scene ({ mode: "2d" | "3d", yaw, camera, sel, boxes: [{ key, kind, x, y, w, h, tone, dim, z }] }) on a 2D
 * context `size` pixels across, in the palette's colours; returns { xray }: how many buildings it faded.
 */
export const scDraw = (ctx, scene, pal, size) => (scene.mode === "3d" ? scDraw3d(ctx, scene, pal, size) : scDraw2d(ctx, scene, pal, size));

/** Whether a point is inside a polygon (even-odd). */
function scInside([px, py], poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** A point on the 2D canvas, as a share of its width and height (fx, fy), in the layout's box through the camera. */
export function scPoint(camera, fx, fy) {
  const v = hxViewBox(camera);
  return { x: v.x + fx * v.w, y: v.y + fy * v.h };
}

/** The box (2D: the file under the point, else its module) or building (2.5D: the nearest whose roof or side holds it) at a canvas point; null for none. */
export function scHit(scene, x, y, size) {
  if (scene.mode === "3d") return [...scIso(scene, size)].reverse().find((b) => [b.roof, ...b.sides].some((p) => scInside([x, y], p)))?.key ?? null;
  const { x: ux, y: uy } = scPoint(scene.camera, x / size.w, y / size.h);
  const at = (b) => ux >= b.x && ux <= b.x + b.w && uy >= b.y && uy <= b.y + b.h;
  return (scene.boxes.find((b) => b.kind !== "module" && at(b)) ?? scene.boxes.find((b) => b.kind === "module" && at(b)))?.key ?? null;
}
