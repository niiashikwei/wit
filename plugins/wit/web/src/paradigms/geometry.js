// Shared SVG geometry for the paradigms: polar coordinates (0 = 12 o'clock, clockwise), arcs,
// ring segments, an orthographic globe projection and easing. Pure functions; every number that
// reaches a path is rounded by pathNum so the markup is stable and testable.

/** A full turn in radians. */
export const TAU = Math.PI * 2;

/** A number for a path: two decimal places at most, never "-0". */
export function pathNum(v) {
  const r = Math.round(v * 100) / 100;
  return String(r === 0 ? 0 : r);
}

/** The point at radius r and angle a (radians, 0 at 12 o'clock, clockwise) around (cx, cy). */
export const polarToXY = (cx, cy, r, a) => ({ x: cx + r * Math.sin(a), y: cy - r * Math.cos(a) });

const pt = (p) => `${pathNum(p.x)} ${pathNum(p.y)}`;
/** The sweep from a0 to a1, clockwise, in (0, TAU]; 0 when the span is empty. */
const sweepOf = (a0, a1) => {
  if (a1 === a0) return 0;
  const d = (a1 - a0) % TAU;
  return d <= 0 ? d + TAU : d;
};
/** Arc commands (no move) from angle a0 sweeping s radians at radius r; dir 1 clockwise, 0 back. */
function arcTo(cx, cy, r, a0, s, dir) {
  const R = `${pathNum(r)} ${pathNum(r)}`;
  const sign = dir ? 1 : -1;
  if (s >= TAU - 1e-9) {
    const half = polarToXY(cx, cy, r, a0 + sign * (TAU / 2));
    return `A${R} 0 1 ${dir} ${pt(half)} A${R} 0 1 ${dir} ${pt(polarToXY(cx, cy, r, a0))}`;
  }
  return `A${R} 0 ${s > TAU / 2 ? 1 : 0} ${dir} ${pt(polarToXY(cx, cy, r, a0 + sign * s))}`;
}

/** An open arc at radius r from angle a0 clockwise to a1; a full turn is drawn as two halves. */
export function arcPath(cx, cy, r, a0, a1) {
  const s = a1 - a0 >= TAU ? TAU : sweepOf(a0, a1);
  if (!s) return "";
  return `M${pt(polarToXY(cx, cy, r, a0))} ${arcTo(cx, cy, r, a0, s, 1)}`;
}

/** A closed annular sector between radii r0 < r1 from a0 clockwise to a1 (r0 = 0 is a pie slice). */
export function ringSegment(cx, cy, r0, r1, a0, a1) {
  const s = a1 - a0 >= TAU ? TAU : sweepOf(a0, a1);
  if (!s) return "";
  if (s === TAU) return `${arcPath(cx, cy, r1, a0, a0 + TAU)} Z M${pt(polarToXY(cx, cy, r0, a0))} ${arcTo(cx, cy, r0, a0, TAU, 0)} Z`;
  const outer = `M${pt(polarToXY(cx, cy, r1, a0))} ${arcTo(cx, cy, r1, a0, s, 1)}`;
  if (r0 <= 0) return `${outer} L${pt({ x: cx, y: cy })} Z`;
  return `${outer} L${pt(polarToXY(cx, cy, r0, a0 + s))} ${arcTo(cx, cy, r0, a0 + s, s, 0)} Z`;
}

/** n equal parts of a turn from `start`, each trimmed by half the gap at both ends. */
export function segmentAngles(n, gap = 0, start = 0) {
  if (!(n > 0)) return [];
  const w = TAU / n;
  return Array.from({ length: n }, (_, i) => {
    const a0 = start + i * w + gap / 2;
    const a1 = start + (i + 1) * w - gap / 2;
    return { a0, a1, mid: (a0 + a1) / 2 };
  });
}

const RAD = Math.PI / 180;
/**
 * Orthographic projection of (lon, lat) in degrees onto a globe of radius r centred at (cx, cy),
 * looking at (lon0, lat0). North is up; `visible` is false on the far side.
 */
export function orthographic(lon, lat, lon0, lat0, r, cx, cy) {
  const [l, p, l0, p0] = [lon * RAD, lat * RAD, lon0 * RAD, lat0 * RAD];
  const cosc = Math.sin(p0) * Math.sin(p) + Math.cos(p0) * Math.cos(p) * Math.cos(l - l0);
  return {
    x: cx + r * Math.cos(p) * Math.sin(l - l0),
    y: cy - r * (Math.cos(p0) * Math.sin(p) - Math.sin(p0) * Math.cos(p) * Math.cos(l - l0)),
    visible: cosc >= -1e-12,
  };
}

/** v held within [lo, hi]. */
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
/** The value t of the way from a to b. */
export const lerp = (a, b, t) => a + (b - a) * t;
/** Slow in, slow out; t outside 0..1 is clamped. */
export function easeInOutCubic(t) {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
}
