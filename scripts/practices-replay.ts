/**
 * Dev only (not shipped): replays the practice measures over real stores and prints distributions
 * only (counts, shares, medians), never prompt text, paths or session ids.
 *
 *   WIT_HOME=<copy of ~/.claude/wit> node scripts/practices-replay.ts [<db folder>]
 *
 * Run it on a copy of the stores: opening one brings its schema up to date, which writes. For
 * each practice: tasks it applies to, how many score 0 and 100, the median, and coded tasks it
 * doesn't apply to; then the inputs of the suspect thresholds (research calls uncapped, UI tasks
 * and their mockups, tests edited but not named for a changed file) and the holdout and
 * before/after counts per card.
 */
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { openStore } from "../plugins/wit/src/core/store.ts";
import { measure, practicesReport, RESEARCH_CAP } from "../plugins/wit/src/analyze/practices.ts";
import { median } from "../plugins/wit/src/improve/compare.ts";
import { EDIT_TOOLS, READ_TOOLS } from "../plugins/wit/src/analyze/tasks.ts";
import { isTestCode } from "../plugins/wit/src/core/code.ts";
import { classifyPath } from "../plugins/wit/src/core/paths.ts";

const dir = process.argv[2] ?? join(process.env.WIT_HOME ?? join(homedir(), ".claude", "wit"), "db");
const now = Date.now();
const IDS = ["tdd", "coverage", "pyramid", "requirements", "research", "plan", "mockup", "parallel"];
const all = new Map<string, number[]>(IDS.map((id) => [id, []]));
let coded = 0, tasks = 0, sessions = 0;
const research: number[] = [];
let uiTasks = 0, uiWithArtifact = 0, testsNotNamed = 0, testsEdited = 0;
const cards = new Map<string, { nWith: number; nWithout: number; sWith: number; sWithout: number; nBefore: number; nSince: number; sBefore: number; sSince: number; states: string[] }>();
const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : "-");

for (const f of readdirSync(dir).filter((x) => x.endsWith(".db"))) {
  const db = openStore(join(dir, f));
  // The project's folder: the commonest working folder its tool calls ran in (for layer globs, coverage scripts, what is in the project).
  const cwd = (db.prepare("select cwd from runs where cwd is not null group by cwd order by count(*) desc limit 1").get() as { cwd: string } | undefined)?.cwd;
  const root = cwd && existsSync(cwd) ? cwd : null;
  const { tasks: ts, per } = measure(db, now, root);
  tasks += ts.length;
  sessions += new Set(ts.map((t) => t.session)).size;
  const evs = db.prepare("select session, started_at as at, kind, name, trigger from runs where kind in ('tool', 'agent') order by started_at").all() as { session: string; at: number; kind: string; name: string; trigger: string | null }[];
  const bySession = new Map<string, typeof evs>();
  for (const e of evs) {
    const s = e.session.split("/agent-")[0]!;
    (bySession.get(s) ?? bySession.set(s, []).get(s)!).push(e);
  }
  const bySess = new Map<string, typeof ts>();
  for (const t of ts) (bySess.get(t.session) ?? bySess.set(t.session, []).get(t.session)!).push(t);
  for (const [s, list] of bySess) {
    let from = 0;
    for (const t of list) {
      const p = per.get(t.id)!;
      if (!p.coded) continue;
      coded++;
      for (const id of IDS) if (p.values[id] !== undefined) all.get(id)!.push(p.values[id]!);
      const work = (bySession.get(s) ?? []).filter((e) => e.at >= from && e.at <= t.endAt);
      const firstEdit = work.find((e) => e.at >= t.at && EDIT_TOOLS.has(e.name));
      const before = work.filter((e) => e.at < (firstEdit?.at ?? t.endAt));
      research.push(before.filter((e) => READ_TOOLS.has(e.name) || e.kind === "agent").length);
      if (p.values.mockup !== undefined) {
        uiTasks++;
        if (before.some((e) => /Artifact|artifacts__/.test(e.name))) uiWithArtifact++;
      }
      if (work.some((e) => EDIT_TOOLS.has(e.name) && e.trigger && isTestCode(classifyPath(root, e.trigger)))) {
        testsEdited++;
        if (p.values.requirements === 0) testsNotNamed++;
      }
      from = t.endAt;
    }
  }
  for (const c of practicesReport(db, now, false, root).cards) {
    const x = cards.get(c.id) ?? cards.set(c.id, { nWith: 0, nWithout: 0, sWith: 0, sWithout: 0, nBefore: 0, nSince: 0, sBefore: 0, sSince: 0, states: [] }).get(c.id)!;
    x.nWith += c.nWith; x.nWithout += c.nWithout; x.sWith += c.sWith; x.sWithout += c.sWithout;
    if (c.history) (x.nBefore += c.history.nBefore, (x.nSince += c.history.nSince), (x.sBefore += c.history.sBefore), (x.sSince += c.history.sSince));
    x.states.push(c.state + (c.history ? `/${c.history.verdict}` : ""));
  }
  db.close();
}

console.log(`${tasks} tasks in ${sessions} sessions, ${coded} coding tasks\n`);
console.log("practice      applies  n/a   score 0  score 100  median");
for (const id of IDS) {
  const v = all.get(id)!;
  console.log(`${id.padEnd(13)} ${String(v.length).padStart(7)} ${String(coded - v.length).padStart(5)} ${pct(v.filter((x) => x === 0).length, v.length).padStart(8)} ${pct(v.filter((x) => x === 100).length, v.length).padStart(10)} ${String(median(v) ?? "-").padStart(7)}`);
}
const r = [...research].sort((a, b) => a - b);
const q = (p: number) => r[Math.min(r.length - 1, Math.floor(p * r.length))] ?? "-";
console.log(`\nresearch calls before the first edit, uncapped: p25 ${q(0.25)} median ${q(0.5)} p75 ${q(0.75)} p90 ${q(0.9)} max ${r.at(-1) ?? "-"}; at or over the cap (${RESEARCH_CAP}): ${pct(r.filter((x) => x >= RESEARCH_CAP).length, r.length)}`);
console.log(`UI coding tasks: ${uiTasks} (${pct(uiTasks, coded)} of coding tasks); with an artifact before the first edit: ${uiWithArtifact}`);
console.log(`coding tasks that edited tests: ${testsEdited}; of them requirements 0: ${testsNotNamed} (${pct(testsNotNamed, testsEdited)})`);
console.log("\ncard          with(tasks/sessions)  without   before    since    states per store");
for (const [id, x] of cards) console.log(`${id.padEnd(13)} ${`${x.nWith}/${x.sWith}`.padStart(12)} ${`${x.nWithout}/${x.sWithout}`.padStart(12)} ${`${x.nBefore}/${x.sBefore}`.padStart(9)} ${`${x.nSince}/${x.sSince}`.padStart(8)}   ${[...new Set(x.states)].join(", ")}`);
