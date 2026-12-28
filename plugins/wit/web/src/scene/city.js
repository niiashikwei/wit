// The WebGL2 3D city (ARCH-43): the 2.5D city's scene (scene/canvas.js's, from code/map.js) drawn by the GPU through
// scene/gl.js, placed by the one projection both renderers share (scene/project.js). cityBoxes turns the scene into
// gl.js's boxes, each scene box an ID (its place + 1): a building inset from its neighbours and as tall as in 2.5D, a
// module a thin plate, in its class's colour; a filtered building, or one in front of the selection that covers it
// (2.5D's x-ray), faded toward the stage's ground; the selection drawn over what stands in front of it, ringed in
// the selection colour. cityStage draws them on a WebGL2 context and eases a turn between quarter turns. Pure but for
// what is injected: the `gl`, the animation frame, the clock and whether motion is reduced. Names carry a city
// prefix: the page bundle shares one scope.
import { glScene } from "./gl.js";
import { CITY_TURN_MS, cityMatrix, cityTurnYaw } from "./project.js";
import { scFill, scIso, scStrips } from "./canvas.js";

/** A module plate's thickness, a building's inset from each neighbour (at most a quarter of its side), and the selection ring's bars, in layout units. */
export const CITY_PLATE = 0.4;
export const CITY_GAP = 0.5;
export const CITY_RING = 1.5;
export const CITY_RING_H = 0.6;
/** The grey a colour the city can't read is drawn in (as the canvas draws a token the page lacks). */
const CITY_GREY = [136, 136, 136];

/** A colour as a 2D context normalises it (#rgb, #rrggbb, rgb() or rgba()) as [r, g, b] bytes; anything else grey. */
export function cityRgb(css) {
  const s = css.trim();
  const hex = s.match(/^#([\da-f]{3}|[\da-f]{6})$/i)?.[1];
  if (hex) return (hex.length === 3 ? [...hex].map((c) => c + c) : hex.match(/../g)).map((h) => parseInt(h, 16));
  const fn = s.match(/^rgba?\(\s*(-?[\d.]+)[\s,]+(-?[\d.]+)[\s,]+(-?[\d.]+)/i);
  return fn ? fn.slice(1, 4).map((v) => Math.min(255, Math.max(0, Math.round(Number(v))))) : CITY_GREY;
}

/** A colour faded toward the ground at `alpha` (1: as it is). */
const cityFade = (c, ground, alpha) => (alpha === 1 ? c : c.map((v, i) => Math.round(v * alpha + ground[i] * (1 - alpha))));

/** The four bars of a ring on a roof (x, y, w, h at height z), each `id` in the selection colour, drawn on top. */
function cityRing(id, [x, y, w, h], z, colour) {
  const r = Math.min(CITY_RING, w / 4, h / 4);
  return [[x, y, w, r], [x, y + h - r, w, r], [x, y, r, h], [x + w - r, y, r, h]].map(([bx, by, bw, bh]) => ({ id, at: [bx, z, by], size: [bw, CITY_RING_H, bh], rgb: colour, top: true }));
}

/**
 * The city's boxes for a 3D scene ({ yaw, sel, boxes: [{ key, kind, x, y, w, h, tone, dim, z }] }) in a palette
 * (scPalette's CSS colours, read through `rgb`) on a canvas of `size` pixels: { boxes (gl.js's), keys (an ID's key
 * is keys[ID − 1]) }.
 */
export function cityBoxes(scene, pal, rgb, size) {
  const alpha = new Map(scIso(scene, size).map((b) => [b.key, b.alpha]));
  const ground = rgb(pal.line);
  const ring = [];
  const boxes = scene.boxes.map((b, i) => {
    const id = i + 1;
    const plate = b.z == null;
    const g = plate ? 0 : Math.min(CITY_GAP, b.w / 4, b.h / 4);
    const roof = [b.x + g, b.y + g, b.w - 2 * g, b.h - 2 * g];
    const height = plate ? CITY_PLATE : b.z;
    const box = { id, at: [roof[0], 0, roof[1]], size: [roof[2], height, roof[3]], rgb: cityFade(rgb(scFill(b, pal)), ground, alpha.get(b.key)) };
    if (b.key !== scene.sel) return box;
    ring.push(...cityRing(id, roof, height, rgb(pal.sel)));
    return { ...box, top: true };
  });
  return { boxes: [...boxes, ...ring], keys: scene.boxes.map((b) => b.key) };
}

/**
 * The city on a WebGL2 context (null with none: the page falls back to the 2.5D canvas). show(scene, pal, rgb, size)
 * uploads the scene's boxes and draws them at its yaw: at once the first time, when the yaw is the one drawn, or when
 * motion is reduced (`still()`); else it eases from the yaw drawn over CITY_TURN_MS, one `frame` at a time by `now()`,
 * saying each frame's yaw through onTurn (the start's at once) and null at the end. pick(x, y) is the key of the
 * building drawn at that canvas pixel, or null; dispose() frees the scene and gives the context back.
 * @param {any} gl
 * @param {{ frame: (f: () => void) => void, now: () => number, still: () => boolean, onTurn?: (yaw: number | null) => void }} opts
 */
export function cityStage(gl, { frame, now, still, onTurn = () => {} }) {
  if (!gl) return null;
  const scene = glScene(gl);
  let keys = [];
  let size = null;
  let shown = null;
  let turn = null;
  let ticking = false;
  const drawAt = (yaw) => {
    shown = yaw;
    scene.draw(cityMatrix(yaw, size));
  };
  function tick() {
    ticking = false;
    if (!turn) return;
    const t = (now() - turn.start) / CITY_TURN_MS;
    drawAt(cityTurnYaw(turn.from, turn.to, t));
    if (t >= 1) {
      turn = null;
      return onTurn(null);
    }
    onTurn(shown);
    ticking = true;
    frame(tick);
  }
  return {
    show(s, pal, rgb, sz) {
      size = sz;
      const c = cityBoxes(s, pal, rgb, sz);
      keys = c.keys;
      scene.setBoxes(c.boxes);
      const to = s.yaw;
      // The turn under way goes on to the same end, drawing the new boxes from its next frame.
      if (turn?.to === to) return;
      if (shown === null || shown === to || still()) {
        if (turn) onTurn(null);
        turn = null;
        return drawAt(to);
      }
      turn = { from: shown, to, start: now() };
      onTurn(shown);
      if (!ticking) {
        ticking = true;
        frame(tick);
      }
    },
    pick(x, y) {
      const id = scene.pick(x, y);
      return keys[id - 1] ?? null;
    },
    dispose() {
      turn = null;
      scene.dispose();
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}

/**
 * The city as the page shows it (ARCH-43, ARCH-22): the scene shown by `city` (cityStage's) and each module's family
 * count strip written on `over`, the 2D context of the overlay the stage lays over the city's canvas, its size. The
 * shell's webgl2 driver and bench:sim's frame (PERF-8) both draw by it, so the frame timed is the frame shown.
 */
export function cityDraw(city, over, scene, pal, rgb, size) {
  city.show(scene, pal, rgb, size);
  scStrips(over, scene, pal, size);
}
