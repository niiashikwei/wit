/**
 * The simulated project's clock, shared by every seed, scenario and the e2e suite: the frozen instant
 * NOW (WIT_E2E_NOW, an ISO time; 2026-06-01T12:00:00Z by default) and the units of time. It imports
 * nothing, so the declaration layer (scenarios and their truth) can use it without reaching Wit's code.
 */
export const NOW_ISO = process.env.WIT_E2E_NOW ?? "2026-06-01T12:00:00Z";
export const NOW = Date.parse(NOW_ISO);
if (!Number.isFinite(NOW)) throw new Error(`WIT_E2E_NOW is not a time: ${NOW_ISO}`);

export const MIN = 60_000;
export const HOUR = 3_600_000;
export const DAY = 86_400_000;
