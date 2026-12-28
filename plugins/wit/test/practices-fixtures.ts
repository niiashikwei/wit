// The Practices report the renderers' tests share: tools of each kind and state, four cards, the
// report P with its tools, and PA with every practice's card (the toggle panel's overlaps read them).
export const cost = (over: object = {}) => ({ waitMs: 0, waitUsd: 0, timeUsd: 0, tokensUsd: 0, netUsd: null, minutes: null, why: "no-hooks", ...over });
export const tool = (over: Record<string, unknown> = {}) => ({
  id: "hook:project:gate", kind: "hook", name: "coverage-gate", group: "project", event: "Stop", on: true, readOnly: false, expect: "e1", builtIn: false,
  practices: ["coverage"], matched: "hook", runs: 40, p95: 41_000, blocks: 3, overrides: 1, status: "active", misses: [], hints: null, waitMs: 9_360_000, warn: null, ...over,
});
export const card = (id: string, over: Record<string, unknown> = {}) => ({ id, label: id.toUpperCase(), group: "Testing", on: true, unit: "%", with: 80, without: 30, nWith: 12, nWithout: 11, gain: null, verdict: "helping", state: "helping", sWith: 5, sWithout: 5, weeks: [], tasks: [], rule: "r", agent: null, hooks: [],
  responsibility: "Does a thing.", measure: "Tasks", better: "higher", since: 0, needed: 10, neededSessions: 8, typicalSessions: 16, holdoutEvery: 5, history: null,
  shared: { corrected: [9, 21], rework: [null, null], cost: [null, null], minutes: [null, null] }, ...over });
export const slow = tool({ warn: { code: "slow", reason: "p95 41 s, over Stop's 10 s budget", item: "slow-hook-coverage-gate" } });
export const missed = tool({ id: "agent:project:pt", kind: "agent", name: "practice-tests", practices: ["tdd", "coverage"], matched: "agent", status: "missed", misses: [{ ts: Date.UTC(2026, 11, 20, 9, 30), session: "s-1" }, { ts: Date.UTC(2026, 11, 19), session: null }], warn: { code: "missed", reason: "missed 2 of 9 tasks", item: "missed-agent-practice-tests" }, runs: 7, p95: null, blocks: 0, overrides: 0 });
export const big = tool({ id: "agent:wit:scout", kind: "agent", group: "wit", name: "scout", practices: [], matched: null, warn: { code: "overpowered", reason: "on Opus, mostly light work", item: "model-agent-scout" }, runs: 5, p95: null });
export const skill = tool({ id: "skill:home:lint", kind: "skill", group: "home", name: "lint", readOnly: true, practices: ["solid"], matched: "name", hints: { given: 4, followed: 3 }, status: "idle", runs: 0, p95: null, blocks: 0, overrides: 0, builtIn: true });
export const TOOLS = [slow, missed, big, skill];
export const tools = {
  tools: TOOLS,
  shared: [missed],
  own: { coverage: [slow], solid: [skill] },
  cost: { tdd: cost({ timeUsd: 25, tokensUsd: 12.5, netUsd: 25, minutes: [10, 20] }), coverage: cost({ waitMs: 9_360_000, waitUsd: 260, timeUsd: 10, netUsd: -250, minutes: [4, 8], why: null }), solid: cost({ why: "no-wait" }), plan: cost() },
  net: { gainedUsd: 146.67, spentUsd: 260, netUsd: -113.33, spentOn: [{ name: "coverage-gate", waitMs: 9_360_000, usd: 260 }, { name: "guard", waitMs: 1000, usd: 1 }, { name: "x", waitMs: 1, usd: 0 }] },
  needs: [{ id: "coverage", label: "COVERAGE", reasons: ["coverage-gate: p95 41 s, over Stop's 10 s budget", "its tools cost more than it saves"] }],
  counts: { kind: { hook: 1, agent: 2, skill: 1 }, status: { active: 2, missed: 1, idle: 1 } },
};
export const CARDS = [card("tdd", { agent: "practice-tests" }), card("coverage", { agent: "practice-tests" }), card("solid", { group: "Design", on: false, agent: "practice-design" }), card("plan", { group: "Process" })];
export const P = { on: 3, total: 4, adherence: 80, gain: { usd: 0, minutes: 0 }, tooEarly: 0, range: "30d", rate: { usdPerHour: 100, isDefault: true }, cards: CARDS, tools, now: 0 };
/** Every practice's card, each with its own reviewer, as the report gives them: the toggle panel's overlaps read them. */
export const PA = { ...P, cards: [...CARDS, card("pyramid", { agent: "practice-tests" }), card("requirements", { group: "Requirements", agent: "practice-requirements" }), card("research", { group: "Process" }), card("mockup", { group: "Process" }), card("router", { group: "Cost", agent: "hook" })] };
