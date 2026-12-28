/**
 * What `wit_practices` answers (2.16 §1): the Practices report over the page's range, the items,
 * your rate, and the practices' tools (carriers, what their waits cost against what they saved,
 * every tool with its warning, the practices that need a look).
 */
import { agentItems, coverage, hookItems, type Range, since, skillItems, toolsTable } from "../analyze/metrics.ts";
import { practicesReport } from "../analyze/practices.ts";
import { practiceTools, type ToolDef } from "../analyze/practiceTools.ts";
import { hookWait } from "../analyze/quality.ts";
import { rateOf } from "../analyze/briefing.ts";
import { fileSource, PRACTICES } from "../hooks/practices.ts";
import { readRates } from "./briefing.ts";
import { modelFit } from "./improvements.ts";
import { itemsView } from "./items.ts";
import type { Project } from "./project.ts";

export function practicesPage(p: Project, range: Range, now: number, routerOn: boolean) {
  const from = since(range, now);
  const report = practicesReport(p.db, now, routerOn, p.root, fileSource, { from, to: now });
  const view = itemsView(p.root);
  const rate = rateOf(readRates(p.root));
  const scope = { range };
  const wait = hookWait(p.db, from, now);
  const tools = practiceTools({
    practices: PRACTICES.map((x) => ({ id: x.id, label: x.label, on: report.cards.find((c) => c.id === x.id)!.on, agent: x.agent, rule: x.rule, subagentRule: x.subagentRule, names: x.names })),
    defs: view.groups.flatMap((g) => g.kinds.flatMap((k) => k.items)) as ToolDef[],
    hooks: hookItems(p.db, "hook", scope, now),
    skills: skillItems(p.db, scope, now, p.def.skills),
    agents: agentItems(p.db, scope, now),
    coverage: coverage(p.db, now, p.def, range).rows,
    fit: modelFit(p, now).agents,
    byHook: wait.byHook,
    cards: report.cards,
    gainMinutes: report.gain.minutes,
    usdPerHour: rate.usdPerHour,
    rules: hookItems(p.db, "rule", scope, now),
    mcp: toolsTable(p.db, scope, now),
  });
  return { ...report, range, items: view, rate, hookWait: { ms: wait.ms, byHook: wait.byHook }, tools };
}
