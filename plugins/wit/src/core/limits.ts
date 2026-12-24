/**
 * Every scale constant History uses, as fields of one object (PERF-8's `limits` row): the filler's
 * `fillStep` and the client models take it, and a scenario passes its own, smaller one, so a scale
 * scenario runs small in `npm test`. The page can't import this file, so the Map's fields (SVG_MAX_NODES, the 3D
 * aggregate) are also in web/src/history/lod.js's `HX_LIMITS`, and the scope cap is the scan's `MAX_FILES`: a unit
 * test (fill.test.ts) holds the three equal, so the page, the bench and the server read one set of figures.
 */
export interface Limits {
  /** First-parent commits History covers, newest first. */
  horizon: number;
  /** Code files above which one repo-wide scope applies to Now and History alike. */
  scopeCap: number;
  /** How far past the horizon the window may run (a share of it) before a batched GC. */
  gcSlack: number;
  /** Frames a range is bucketed into at most. */
  frameBuckets: number;
  /** Boxes the 3D view draws before it aggregates. */
  aggregate3d: number;
  /** Files above which a commit is left out of the co-change counts. */
  couplingSkip: number;
  /** Visible nodes the Map draws as SVG; above it, canvas. */
  SVG_MAX_NODES: number;
}

/** The production defaults. */
export const LIMITS: Readonly<Limits> = Object.freeze({
  horizon: 20_000,
  scopeCap: 20_000,
  gcSlack: 0.1,
  frameBuckets: 4_000,
  aggregate3d: 3_000,
  couplingSkip: 50,
  SVG_MAX_NODES: 6_000,
});

/** How many first-parent commits History may hold before a batched GC: the horizon and its slack. */
export const gcWindow = (limits: Pick<Limits, "horizon" | "gcSlack">): number => Math.ceil(limits.horizon * (1 + limits.gcSlack));
