// The 3D city's one projection (ARCH-43): where a point of the layout's box, at a height, lands on a canvas,
// for both 3D renderers. The ground is turned by the yaw about the box's middle (exactly, in the quarter turns
// the link holds; by the angle in between while a turn eases) and seen from above at 30°, isometric, fitted
// so the whole box up to the tallest building fills the canvas. The 2.5D canvas (scene/canvas.js) draws by
// it, the WebGL2 city (scene/city.js) by its matrix, and the browser's pixel probes compute from it. Pure; names
// carry a city prefix: the page bundle shares one scope.
import { HX_BOX } from "../history/layout.js";

/** The tallest building, in layout units. */
export const CITY_TALL = 66;
/** How long a turn between quarter turns takes, in ms (at once when motion is reduced). */
export const CITY_TURN_MS = 400;
/** The canvas's padding around the fitted box, in pixels. */
const CITY_PAD = 8;
const CITY_C30 = Math.cos(Math.PI / 6);

/** A yaw as degrees in [0, 360). */
const cityDeg = (yaw) => ((yaw % 360) + 360) % 360;

/** A layout point turned by `yaw` degrees about the box's middle: [rx, ry], exact in quarter turns. */
export function cityTurn(x, y, yaw) {
  const dx = x - HX_BOX.w / 2;
  const dy = y - HX_BOX.h / 2;
  const d = cityDeg(yaw);
  if (d === 0) return [dx, dy];
  if (d === 90) return [-dy, dx];
  if (d === 180) return [-dx, -dy];
  if (d === 270) return [dy, -dx];
  const a = (d * Math.PI) / 180;
  return [dx * Math.cos(a) - dy * Math.sin(a), dx * Math.sin(a) + dy * Math.cos(a)];
}

/** A turned point at height z, seen from above at 30° (before the fit). */
const citySee = (rx, ry, z) => [(rx - ry) * CITY_C30, (rx + ry) / 2 - z];

/**
 * The fit of the whole box (turned by `yaw`, up to the tallest building) into a canvas of `size` pixels: a turned
 * point at a height to the canvas's pixels, the same for any content.
 */
export function cityFit(yaw, size) {
  const pts = [[0, 0], [HX_BOX.w, 0], [HX_BOX.w, HX_BOX.h], [0, HX_BOX.h]].flatMap(([x, y]) => {
    const [rx, ry] = cityTurn(x, y, yaw);
    return [citySee(rx, ry, 0), citySee(rx, ry, CITY_TALL)];
  });
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const s = Math.min((size.w - 2 * CITY_PAD) / (Math.max(...xs) - Math.min(...xs)), (size.h - 2 * CITY_PAD) / (Math.max(...ys) - Math.min(...ys)));
  const ox = (size.w - s * (Math.max(...xs) - Math.min(...xs))) / 2 - s * Math.min(...xs);
  const oy = (size.h - s * (Math.max(...ys) - Math.min(...ys))) / 2 - s * Math.min(...ys);
  return (rx, ry, z) => {
    const [x, y] = citySee(rx, ry, z);
    return [ox + s * x, oy + s * y];
  };
}

/** Where a layout point (x, y) at height z lands on a canvas of `size` pixels at `yaw` degrees: [x, y] from the top left. */
export function cityAt(yaw, size) {
  const fit = cityFit(yaw, size);
  return (x, y, z) => {
    const [rx, ry] = cityTurn(x, y, yaw);
    return fit(rx, ry, z);
  };
}

/**
 * The same projection as a WebGL matrix (column-major) for world points (layout x, height, layout y): x and y to
 * the canvas as cityAt puts them, depth from the near side of the box (−1) to its far side, along the line of
 * sight (a turned point's rx + ry + height, nearer the larger), so the GPU hides what the canvas draws over.
 */
export function cityMatrix(yaw, size) {
  const fit = cityFit(yaw, size);
  // An affine map is its value at the origin and its change along each axis.
  const clip = ([x, h, y]) => {
    const [rx, ry] = cityTurn(x, y, yaw);
    const [px, py] = fit(rx, ry, h);
    return [(2 * px) / size.w - 1, 1 - (2 * py) / size.h, -(rx + ry + h) / (HX_BOX.w + HX_BOX.h + CITY_TALL)];
  };
  const o = clip([0, 0, 0]);
  const m = new Float32Array(16);
  [[1, 0, 0], [0, 1, 0], [0, 0, 1]].forEach((e, c) => clip(e).forEach((v, r) => { m[c * 4 + r] = v - o[r]; }));
  o.forEach((v, r) => { m[12 + r] = v; });
  m[15] = 1;
  return m;
}

/** The yaw drawn at `t` (0 to 1) of a turn from `from` to `to` degrees, the short way round, in [0, 360); t ≥ 1 is `to`. */
export function cityTurnYaw(from, to, t) {
  if (t >= 1) return to;
  const d = cityDeg(to - from + 180) - 180;
  return cityDeg(from + d * Math.max(0, t));
}
