/**
 * The page's own small rules, apart from its DOM: where a chart tip goes (UI-31), how long a toast
 * stays (UI-33), and what a desktop-app page says when it can't reach Wit or ask Claude (UI-32).
 */
import { countOf } from "./format.js";

/** Where a tip of size w×h goes for a point (x, y): 12 px right and above it, kept 8 px inside the screen. */
export function tipPlace(x, y, w, h, viewW) {
  return { left: Math.max(8, Math.min(viewW - w - 8, x + 12)), top: Math.max(8, y - h - 10) };
}

/** A toast goes by itself after this long. */
export const TOAST_MS = 6000;

const UNREACHABLE = "This view can't reach servers on your Mac here. Open the page in the Claude desktop app.";
const HOST_PROBLEMS = {
  server_not_connected: { kind: "nohost", why: "The wit server isn't reachable from here. Start it in your project (npx github:niiashikwei/wit) and open the address it prints, or add it to the Claude desktop app." },
  not_granted: { kind: "nohost", why: UNREACHABLE },
  capability_disabled: { kind: "nohost", why: UNREACHABLE },
  capability_removed: { kind: "nohost", why: UNREACHABLE },
  approval_required: { kind: "approval" },
  not_in_manifest: { kind: "nohost", why: "The wit server is turned off for this page. Turn it back on in the page's permissions." },
  blocked_by_policy: { kind: "nohost", why: "Your organization's policy blocks this server for you." },
};

/** A desktop-app error that is about reaching Wit at all: how the page shows it. Null for any other error. */
export function hostProblem(code) {
  return Object.hasOwn(HOST_PROBLEMS, code ?? "") ? HOST_PROBLEMS[code] : null;
}

/** What Explain asks Claude: the improvement, its evidence and fix, and the project's numbers (k: the last 7 days, p95 already formatted). */
export function explainPrompt(i, k) {
  return `You advise a developer on their Claude Code setup (hooks, skills and agents in a project). In plain words and at most 4 short sentences, say why this improvement matters for them and the first concrete step. No headings, no lists.
Improvement: ${i.title}
Evidence: ${i.evidence}
Suggested fix: ${i.how}
Context, last 7 days: ${countOf(k.hookRuns, "hook run")}, p95 ${k.hookP95}, ${countOf(k.blocks, "block")}, ${k.hintsConverted}/${k.hints} skill hints followed, ${countOf(k.agentRuns, "agent run")} over ${countOf(k.sessions, "session")}.`;
}

/** What Explain says when Claude can't answer. */
export function explainFailure(code) {
  return code === "not_granted" ? "Explanations need your OK for this page to ask Claude." : code === "rate_limited" ? "Too many requests just now; try again in a minute." : "Couldn't get an explanation this time.";
}
