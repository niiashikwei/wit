/**
 * Practices that reach subagents, end to end in headless Chrome: a session that delegated 24 runs,
 * each with its own sidechain and its own TDD arm (12 red-first with the rule, 12 without, two of
 * which were asked for a failing test first in their delegation prompt), under a CLAUDE.md that asks
 * for TDD too. The session is in TDD's with arm, so its task, which delegated runs held out of TDD,
 * is left out of the sessions' contrast. The TDD card shows both units, its pill the runs' verdict,
 * the mixed task and the prompted runs left out and counted, and the CLAUDE.md note; plan says it is measured on sessions only. Skips with a
 * message when no Chrome is installed.
 *
 * Run: npm run build && npx playwright test practices-subagents
 */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { answersFor, axe, openPage, uiTest } from "./fixtures.ts";
import { ago, projectDir } from "./req-coach-seed.ts";

const RUNS = 24;

const test = uiTest("wit-prac-sub", {
  extra: (root, tmp) => {
    const dir = projectDir(root, tmp);
    const sub = join(dir, "sa", "subagents");
    mkdirSync(sub, { recursive: true });
    const b = { sessionId: "sa", cwd: root, gitBranch: "main" };
    const start = ago(6 * 60);
    const iso = (t: number) => new Date(t).toISOString();
    const main = [JSON.stringify({ ...b, type: "user", timestamp: iso(start), uuid: "sa-u0", message: { role: "user", content: "build the importer, one helper per file" } })];
    // The session itself is in TDD's with arm, so its one task, which delegated runs held out of TDD, is mixed.
    const arms: string[] = [JSON.stringify({ ts: Math.floor(start / 1000), s: "sa", id: "tdd", arm: "with" })];
    for (let i = 0; i < RUNS; i++) {
      const at = start + (i + 1) * 10 * 60_000;
      const a = `run${i}`;
      const with_ = i % 2 === 0;
      const prompt = !with_ && i < 4 ? `Build src/h${i}.ts. Write the failing test first.` : `Build src/h${i}.ts and test it.`;
      main.push(JSON.stringify({ ...b, type: "assistant", timestamp: iso(at), uuid: `sa-a${i}`, message: { model: "claude-sonnet-4-5", role: "assistant", usage: { input_tokens: 100, output_tokens: 50 }, content: [{ type: "tool_use", id: `sa-t${i}`, name: "Agent", input: { subagent_type: "general-purpose", description: `helper ${i}`, prompt } }] } }));
      main.push(JSON.stringify({ ...b, type: "user", timestamp: iso(at + 8 * 60_000), uuid: `sa-r${i}`, toolUseResult: { agentId: a }, message: { role: "user", content: [{ type: "tool_result", tool_use_id: `sa-t${i}`, content: "done" }] } }));
      const steps: [string, Record<string, unknown>, boolean][] = with_
        ? [["Write", { file_path: join(root, "test", `h${i}.test.ts`), content: "x" }, false], ["Bash", { command: "npm test" }, true], ["Edit", { file_path: join(root, "src", `h${i}.ts`), old_string: "a", new_string: "b" }, false], ["Bash", { command: "npm test" }, false]]
        : [["Edit", { file_path: join(root, "src", `h${i}.ts`), old_string: "a", new_string: "b" }, false], ["Bash", { command: "npm test" }, false]];
      const lines = steps.flatMap(([name, input, error], k) => [
        JSON.stringify({ ...b, isSidechain: true, agentId: a, type: "assistant", timestamp: iso(at + (k + 1) * 60_000), uuid: `${a}-a${k}`, message: { model: "claude-sonnet-4-5", role: "assistant", usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: "tool_use", id: `${a}-t${k}`, name, input }] } }),
        JSON.stringify({ ...b, isSidechain: true, agentId: a, type: "user", timestamp: iso(at + (k + 1) * 60_000 + 1000), uuid: `${a}-r${k}`, message: { role: "user", content: [{ type: "tool_result", tool_use_id: `${a}-t${k}`, content: error ? "1 failing" : "ok", ...(error ? { is_error: true } : {}) }] } }),
      ]);
      writeFileSync(join(sub, `agent-${a}.jsonl`), lines.join("\n") + "\n");
      arms.push(JSON.stringify({ ts: Math.floor(at / 1000), s: "sa", a, id: "tdd", arm: with_ ? "with" : "without" }));
    }
    writeFileSync(join(dir, "sa.jsonl"), main.join("\n") + "\n");
    const data = join(tmp, "data", "practices");
    mkdirSync(data, { recursive: true });
    writeFileSync(join(data, "arms.jsonl"), arms.join("\n") + "\n");
    const since = Math.floor(ago(7 * 60) / 1000);
    writeFileSync(join(data, "state.json"), JSON.stringify({ tdd: { on: true, since }, plan: { on: true, since } }));
    writeFileSync(join(root, "CLAUDE.md"), "## Writing code\nWrite the failing test first, then the code.\n");
  },
});

const card = (id: string) => `#v-practices .pr-card[data-id="${id}"]`;

// @req PRAC-37 PRAC-36 PRAC-34
test("the TDD card shows its sessions and its subagent runs, each with a verdict, the pill naming the runs, the mixed task and the prompted runs left out and counted, and the CLAUDE.md overlap; plan is sessions only", async ({ S }) => {
  const d = answersFor(S, [["wit_practices", {}]])[0] as { cards: { id: string; state: string; verdict: string; verdictBy: string | null; claudeMd: boolean; mixed: number; runs: { nWith: number; nWithout: number; prompted: number; verdict: string } | null }[] };
  const tdd = d.cards.find((c) => c.id === "tdd")!;
  assert.deepEqual(tdd.runs, { nWith: 12, nWithout: 10, prompted: 2, with: 100, without: 0, verdict: "helping" });
  assert.deepEqual([tdd.verdict, tdd.verdictBy, tdd.state, tdd.claudeMd, tdd.mixed], ["early", "runs", "helping", true, 1]);
  const { page, errors } = await openPage(S, "#practices");
  assert.match(await page.$eval(`${card("tdd")} .pr-gist`, (g) => (g as HTMLElement).innerText), /Helping · subagent runs/, "the collapsed card's pill names its unit");
  await page.click(`${card("tdd")} .pr-more`);
  await page.waitForFunction((sel) => document.querySelector(sel)?.classList.contains("open"), card("tdd"));
  const body = await page.$eval(`${card("tdd")} .pr-detail`, (b) => (b as HTMLElement).innerText.replace(/\s+/g, " "));
  for (const t of [
    "Your sessions: 0 tasks in 0 sessions with · 0 tasks in 0 sessions without · Too early. 1 task left out of your sessions: each delegated a subagent run on the other arm, so its work was done both with the rule and without it.",
    "Subagent runs: 12 with · 10 without · Helping. 2 left out of without: their delegation prompt already asked for it.",
    "Judged run by run: 12 subagent runs with it, 10 without. Your sessions are still too early",
    "Your CLAUDE.md asks for this too",
    "the holdout measures Wit's rule on top of CLAUDE.md.",
  ]) assert.ok(body.includes(t), `${t}\n in: ${body}`);
  assert.deepEqual(await axe(page), []);
  await page.click(`${card("tdd")} .pr-less`);
  await page.click(`${card("plan")} .pr-more`);
  await page.waitForFunction((sel) => document.querySelector(sel)?.classList.contains("open"), card("plan"));
  assert.match(await page.$eval(`${card("plan")} .pr-detail`, (b) => (b as HTMLElement).innerText), /Measured on your sessions only: this practice is about how the main thread works with its subagents/);
  assert.deepEqual(errors, []);
  await page.close();
});
