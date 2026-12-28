// What an answer from the live data (web/src/live.js) does to the page, by tool: a table, so a new
// tool or Setup panel is one entry. The page is passed in as hooks (its state, the inputs it reads
// with, how it draws), so this is unit-tested with a fake page (test/liveroutes.test.ts); the hooks
// themselves are the shell's DOM glue.
import { liveKey } from "./live.js";

/** Failures that are about reaching the server at all, not one tool: the page says so as a whole. */
export const CONNECTION_CODES = ["server_not_connected", "not_granted", "capability_disabled", "capability_removed", "approval_required", "not_in_manifest", "blocked_by_policy"];

function setDefinitions(p, d) {
  p.state.defs = d.definitions;
  p.crumbs();
}
/** The tokens answer: kept, and the scope bar drawn again (its branch list reads the sessions' branches). */
function keepTokens(p, d) {
  p.state.tok = d;
  p.scope();
}
function showMoments(p, d) {
  p.coachMoments(d);
}
/** The overview answer for the page's scope: kept (the project it names is the page's project), and the project button drawn again. */
function keepOverview(p, d) {
  p.state.overview = d;
  p.syncProject();
}
/** A Practices › Tools panel's route: its answer goes in `state[key]`, then it is drawn. */
function panelRoute(key, render) {
  return (p, d) => {
    p.state[key] = d;
    p.render[render]();
  };
}

/**
 * By tool: `view` runs when the answer is for the input the views read (after it is kept in
 * `state.sdlc`); `panel` when it is for the input Setup's panel reads, whose error line is `err`;
 * `lazy` instead of both, for an answer read for one tab on its own input (History's teaser).
 * Every Setup panel has an entry with `panel`.
 * @type {Record<string, { view?: (p: any, d: any) => void, panel?: (p: any, d: any) => void, lazy?: (p: any, d: any) => void, err?: string }>}
 */
export const LIVE_ROUTES = {
  wit_definitions: { view: setDefinitions },
  wit_prompts: { view: showMoments },
  wit_tokens: { view: keepTokens, panel: panelRoute("tok", "tokens"), err: "err-tok" },
  wit_overview: { panel: keepOverview },
  wit_timeline: { panel: panelRoute("tl", "timeline"), err: "err-tl" },
  wit_items: { panel: panelRoute("rows", "table"), err: "err-table" },
  // History's teaser (ARCH-25): read lazily for the Code tab (its own input, not the views'), kept and drawn there.
  wit_evolution: { lazy: keepTeaser },
};

/** The teaser: kept whatever the views read, the Code tab drawn again when it is on screen. */
function keepTeaser(p, d) {
  p.state.teaser = d;
  if (p.state.view === "code") p.redraw();
}
/** The teaser's until (live.js): reached once History is ready for it or says why it can't be; History's own event reads it again. */
export const teaserReached = (d) => !!d && (d.ready || d.reason != null);

const sameArgs = (tool, a, b) => liveKey(tool, a) === liveKey(tool, b);
/** Whether an answer is for the input Setup's panel for `tool` reads now (an answer for an input gone since is not). */
const forPanel = (p, tool, args) => {
  const want = p.panelArgs()[tool];
  return !!want && sameArgs(tool, args, want);
};

/** A good answer: kept for the views when it is for their input, drawn in Setup's panel when it is for its, and the view on screen drawn again. */
export function liveAnswer(p, tool, args, d) {
  p.connected();
  const route = LIVE_ROUTES[tool] ?? {};
  if (route.lazy) return route.lazy(p, d);
  if (sameArgs(tool, args, p.viewArgs(tool))) {
    p.state.sdlc[tool] = d;
    route.view?.(p, d);
  }
  const isPanel = forPanel(p, tool, args);
  if (isPanel) {
    if (route.err) p.hideError(route.err);
    route.panel(p, d);
  }
  // Only the view on screen is drawn again; the others draw from state.sdlc when their tab is clicked.
  if (p.viewTools().includes(tool) || (isPanel && p.state.view === "practices")) p.redraw();
}

/** A failed read: a connection problem for the whole page; a Practices › Tools panel's on its own line while Practices is on screen; the view on screen's status. */
export function liveFailure(p, tool, args, err) {
  if (CONNECTION_CODES.includes(err?.code)) return p.handleError(err);
  const route = LIVE_ROUTES[tool];
  if (route?.err && p.state.view === "practices" && forPanel(p, tool, args)) p.handleError(err, route.err);
  if (p.viewTools().includes(tool)) p.syncStatus();
}
