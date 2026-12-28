// What a live answer does to the page, by tool (web/src/liveroutes.js): a fake page records every hook.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CONNECTION_CODES, LIVE_ROUTES, liveAnswer, liveFailure, teaserReached } from "../web/src/liveroutes.js";

const VIEW_ARGS = { range: "7d" };
/** Practices › Tools' panels (what Setup's were, 2.16) and the inputs they read with, as the page's panelArgs() gives them. */
const PANELS: Record<string, Record<string, unknown>> = {
  wit_overview: { range: "7d" },
  wit_timeline: { range: "24h" },
  wit_tokens: { range: "30d" },
  wit_items: { kind: "skill", range: "30d" },
};

/** A page on `view` that shows `tools`, recording what the routes do to it in order. */
function page(view = "overview", tools = ["wit_status", "wit_definitions"]) {
  const did: string[] = [];
  const log = (s: string) => () => { did.push(s); };
  const p = {
    did,
    state: { view, sdlc: {} as Record<string, unknown> } as Record<string, unknown> & { sdlc: Record<string, unknown> },
    viewArgs: () => VIEW_ARGS,
    panelArgs: () => PANELS,
    viewTools: () => tools,
    connected: log("connected"),
    crumbs: log("crumbs"),
    scope: log("scope"),
    coachMoments: (d: unknown) => did.push(`coach ${JSON.stringify(d)}`),
    syncProject: log("syncProject"),
    hideError: (id: string) => did.push(`hide ${id}`),
    handleError: (err: { message?: string } | null, section?: string) => did.push(`error ${err?.message ?? err} ${section ?? "page"}`),
    syncStatus: log("syncStatus"),
    redraw: log("redraw"),
    render: Object.fromEntries(["live", "overview", "timeline", "coverage", "tokens", "table"].map((k) => [k, log(`render ${k}`)])),
  };
  return p;
}

// @req UI-26
test("an answer for the views' input is kept for the views; the view on screen is drawn again, the others not", () => {
  const p = page();
  liveAnswer(p, "wit_status", VIEW_ARGS, { s: 1 });
  assert.deepEqual(p.state.sdlc, { wit_status: { s: 1 } });
  assert.deepEqual(p.did, ["connected", "redraw"]);
  const q = page("flow", ["wit_dora", "wit_definitions"]);
  liveAnswer(q, "wit_status", VIEW_ARGS, { s: 2 });
  assert.deepEqual(q.state.sdlc, { wit_status: { s: 2 } }, "kept for when its tab is clicked");
  assert.deepEqual(q.did, ["connected"], "not drawn: not on screen");
  // An answer for an input that has gone since (another range): not kept (the view on screen still redraws from what it has).
  const r = page();
  liveAnswer(r, "wit_status", { range: "30d" }, { s: 3 });
  assert.deepEqual(r.state.sdlc, {});
  assert.deepEqual(r.did, ["connected", "redraw"]);
});

// @req UI-26
test("the definitions, tokens and prompts answers also set the page's own state", () => {
  const p = page();
  liveAnswer(p, "wit_definitions", VIEW_ARGS, { definitions: ["d"] });
  assert.deepEqual(p.state.defs, ["d"]);
  assert.deepEqual(p.did, ["connected", "crumbs", "redraw"], "the crumbs show the definitions, then the view is drawn");
  const q = page();
  liveAnswer(q, "wit_tokens", VIEW_ARGS, { t: 1 });
  assert.deepEqual([q.state.tok, q.state.sdlc.wit_tokens], [{ t: 1 }, { t: 1 }]);
  assert.deepEqual(q.did, ["connected", "scope"], "the scope bar's branch list reads the sessions' branches; Cost's tokens are not on Overview");
  const r = page("coach", ["wit_prompts", "wit_definitions"]);
  liveAnswer(r, "wit_prompts", VIEW_ARGS, { moments: [] });
  assert.deepEqual(r.did, ["connected", `coach {"moments":[]}`, "redraw"]);
});

// @req UI-26
test("an answer for a Practices panel's input sets its state, hides its error line and draws it; the view is drawn again only on Practices", () => {
  const cases: [string, string, string[]][] = [
    ["wit_overview", "overview", ["syncProject"]],
    ["wit_timeline", "tl", ["hide err-tl", "render timeline"]],
    ["wit_tokens", "tok", ["hide err-tok", "render tokens"]],
    ["wit_items", "rows", ["hide err-table", "render table"]],
  ];
  for (const [tool, key, did] of cases) {
    const p = page("practices", ["wit_products", "wit_definitions"]);
    liveAnswer(p, tool, PANELS[tool]!, { from: tool });
    assert.deepEqual(p.state[key], { from: tool }, tool);
    assert.deepEqual(p.did, ["connected", ...did, "redraw"], tool);
    const q = page("overview");
    liveAnswer(q, tool, PANELS[tool]!, { from: tool });
    assert.deepEqual(q.did, ["connected", ...did], `${tool}: drawn, but the view on screen is not Practices`);
  }
  // The panel's input and the views' alike (overview reads 7d both ways): kept for the views and in the panel.
  const p = page("practices", ["wit_overview"]);
  liveAnswer(p, "wit_overview", VIEW_ARGS, { c: 1 });
  assert.deepEqual([p.state.sdlc.wit_overview, p.state.overview], [{ c: 1 }, { c: 1 }]);
  // An answer for a panel's old input is not the panel's.
  const q = page("practices");
  liveAnswer(q, "wit_timeline", { range: "7d", session: "old" }, { old: true });
  assert.equal(q.state.tl, undefined);
  assert.deepEqual(q.did, ["connected"]);
});

// @req UI-26
test("every Practices panel has a route that draws it, and each panel with an error line names it", () => {
  for (const tool of Object.keys(PANELS)) assert.equal(typeof LIVE_ROUTES[tool]?.panel, "function", tool);
  // Setup's Running now and Coverage panels are gone (2.16): Overview has what's running, Tools' scope tables the usage check.
  assert.ok(!("wit_live" in LIVE_ROUTES) && !("wit_coverage" in LIVE_ROUTES));
  assert.deepEqual(Object.entries(LIVE_ROUTES).filter(([, r]) => r.err).map(([t, r]) => [t, r.err]), [
    ["wit_tokens", "err-tok"], ["wit_timeline", "err-tl"], ["wit_items", "err-table"],
  ]);
});

// @req UI-26
test("a failure: a connection problem is the page's; a Practices panel's shows on its line while Practices is on screen; the view on screen's marks it stale", () => {
  for (const code of CONNECTION_CODES) {
    const p = page();
    liveFailure(p, "wit_status", VIEW_ARGS, { code, message: code });
    assert.deepEqual(p.did, [`error ${code} page`], code);
  }
  const p = page("practices");
  liveFailure(p, "wit_timeline", PANELS.wit_timeline!, { code: "tool_error", message: "boom" });
  assert.deepEqual(p.did, ["error boom err-tl"]);
  const q = page("overview");
  liveFailure(q, "wit_timeline", PANELS.wit_timeline!, { code: "tool_error", message: "boom" });
  assert.deepEqual(q.did, [], "Practices is not on screen");
  const r = page("practices");
  liveFailure(r, "wit_timeline", { range: "7d" }, new Error("old input"));
  assert.deepEqual(r.did, [], "the panel reads another input now");
  const s = page("practices", ["wit_overview"]);
  liveFailure(s, "wit_overview", PANELS.wit_overview!, new Error("no line"));
  assert.deepEqual(s.did, ["syncStatus"], "a panel with no error line of its own: only the view's status");
  const t = page();
  liveFailure(t, "wit_status", VIEW_ARGS, null);
  assert.deepEqual(t.did, ["syncStatus"], "the view on screen's tool");
  const u = page();
  liveFailure(u, "wit_health", VIEW_ARGS, new Error("x"));
  assert.deepEqual(u.did, [], "another view's tool: nothing now");
});

// @req ARCH-25 UI-26
test("History's teaser (wit_evolution, its teaser detail): kept for the Code tab whatever the views read, drawn again on the Code tab only; its until is reached once it is ready or can't be", () => {
  const p = page("code", ["wit_codebase", "wit_definitions"]);
  const teaser = { ready: false, reason: null, range: { from: null } };
  liveAnswer(p, "wit_evolution", { detail: "teaser" }, teaser);
  assert.equal(p.state.teaser, teaser);
  assert.deepEqual(p.did, ["connected", "redraw"]);
  const off = page("flow");
  liveAnswer(off, "wit_evolution", { detail: "teaser" }, teaser);
  assert.deepEqual(off.did, ["connected"], "kept, not drawn, off the Code tab");
  assert.equal(off.state.sdlc.wit_evolution, undefined, "never one of the views' answers");
  assert.deepEqual([teaserReached(teaser), teaserReached({ ready: true, reason: null }), teaserReached({ ready: false, reason: "no_history" }), teaserReached(undefined)], [false, true, true, false]);
});
