/** The e2e suite's frozen instant: WIT_E2E_NOW (an ISO time), 2026-06-01T12:00:00Z by default. Seeds, the server and the page all read it. */
export const NOW_ISO = process.env.WIT_E2E_NOW ?? "2026-06-01T12:00:00Z";
export const NOW = Date.parse(NOW_ISO);
if (!Number.isFinite(NOW)) throw new Error(`WIT_E2E_NOW is not a time: ${NOW_ISO}`);
