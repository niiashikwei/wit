/**
 * Untrusted strings reach the page only as text, end to end (PKG-10): a project whose prompts,
 * branch, file names, tool and MCP server names, skill, agent and hook names, commands, errors and a
 * registry listing all carry markup that would run if it were ever parsed; every view (summary and
 * details) is opened and nothing ran, no element of the markup exists, and the strings show as text.
 * Skips with a message when no Chrome is installed.
 *
 * Run: npm run build && npx playwright test req-shell-poison
 */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openPage, ready, VIEWS, uiTest } from "./fixtures.ts";
import { claudeSession, DAY, hookRuns, HOUR, marketplace, MIN, NOW } from "./req-shell-seed.ts";

/** Markup that sets a flag if it is ever parsed: an image's error handler, and a bold tag to find. */
const BAD = `<img src=x class=pwn onerror="window.__pwned=1"><b class=pwn>bold</b>`;

const test = uiTest("wit-req-poison", {
  extra: (root, tmp) => {
    // A skill, an agent and a hook whose names carry the markup (file names may hold < > " =).
    const skill = join(root, ".claude", "skills", `tidy${BAD.replace(/\//g, "")}`);
    mkdirSync(skill, { recursive: true });
    writeFileSync(join(skill, "SKILL.md"), `---\nname: tidy${BAD.replace(/\//g, "")}\ndescription: ${BAD}\n---\nTidy.\n`);
    writeFileSync(join(root, ".claude", "agents", "spy.md"), `---\nname: spy${BAD.replace(/\//g, "")}\ndescription: ${BAD}\n---\nLook.\n`);
    mkdirSync(join(root, ".claude", "hooks"), { recursive: true });
    const hook = `guard${BAD.replace(/\//g, "")}`;
    writeFileSync(join(root, ".claude", "hooks", `${hook}.sh`), "#!/bin/sh\nexit 2\n");
    writeFileSync(join(root, ".claude", "settings.json"), JSON.stringify({ hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: `bash '.claude/hooks/${hook}.sh'` }] }] } }));
    hookRuns(tmp, root, Array.from({ length: 6 }, (_, i) => ({ at: NOW - (50 - i) * MIN, script: hook, ms: 1500, event: "PreToolUse", tool: "Bash", session: "p1", exit: i % 2 ? 2 : 0 })));
    // Sessions whose prompts, branch, files, commands, tool names and errors carry it, over a week.
    for (let d = 0; d < 8; d++)
      claudeSession(tmp, root, {
        id: `p${d}`, at: NOW - d * DAY - HOUR, branch: `feat/${BAD}`,
        usage: { input: 3000, output: 400, read: 30_000, write: 1000 },
        prompts: [`fix the crash in ${BAD} so npm test passes`, `explain ${BAD}`, `refactor src/${BAD}.ts`],
        calls: [
          { name: "Read", input: { file_path: `${root}/src/${BAD}.ts` } },
          { name: "Bash", input: { command: `npm test -- ${BAD}` }, error: true },
          { name: `mcp__evil${BAD.replace(/[^a-z<>= "]/gi, "")}__run`, input: { q: BAD } },
          { name: "Skill", input: { skill: `tidy${BAD.replace(/\//g, "")}` } },
          { name: "Task", input: { subagent_type: `spy${BAD.replace(/\//g, "")}`, description: BAD, prompt: BAD } },
        ],
        rows: [{ type: "system", subtype: "stop_hook_summary", toolUseID: `p${d}-stop`, hookInfos: [{ command: `echo ${BAD} and keep going until the tests pass for real`, durationMs: 900 }] }],
      });
    // A registry listing whose name and description carry it.
    writeFileSync(join(root, "package.json"), JSON.stringify({ dependencies: { stripe: "1" } }));
    marketplace(tmp, "claude-plugins-official", [{ name: `stripe${BAD.replace(/\//g, "")}`, description: BAD, keywords: ["stripe"] }]);
  },
});

// @req PKG-10
test("every view, summary and details, renders poisoned prompts, branch, file, tool, skill, agent, hook and listing names as text: nothing runs and no element of theirs exists", async ({ S }) => {
  const seen = new Set<string>();
  // Every view, and each of Practices' Views (Tools holds what Setup did, 2.16).
  const pages = VIEWS.flatMap((v) => (v === "practices" ? ["practices", "practices:tools", "practices:products", "practices:machine"] : [v]));
  for (const v of pages) {
    const [view, pic] = v.split(":");
    const { page, errors } = await openPage(S, `#${view}?${pic ? `pic=${pic}&` : ""}details=1`);
    await ready(page, view!);
    // Every view's details and its tables: Practices › Tools' run-by-run tabs, the Coach's first prompt, the Compare drawer.
    if (v === "practices:tools") for (const k of ["hook", "rule", "skill", "agent", "tool"]) await page.click(`#ttabs [data-k=${k}]`);
    if (v === "coach") await page.locator("#v-coach .ptl-row").first().click().catch(() => null);
    if (v === "overview") {
      await page.click("#open-cmp");
      await page.waitForSelector("#drawer[open], #drawer:not([hidden])", { state: "attached" }).catch(() => null);
    }
    await page.waitForLoadState("networkidle").catch(() => null);
    const r = await page.evaluate(() => ({
      pwned: (window as unknown as { __pwned?: number }).__pwned,
      elements: document.querySelectorAll(".pwn, img[src=x]").length,
      text: document.body.innerText,
    }));
    assert.equal(r.pwned, undefined, `${v}: the markup ran`);
    assert.equal(r.elements, 0, `${v}: the markup became elements`);
    for (const m of r.text.matchAll(/<img src=x class=pwn|<b class=pwn>/g)) seen.add(`${v}:${m[0]}`);
    assert.deepEqual(errors.filter((e) => !/Failed to load resource/.test(e)), [], v);
    await page.close();
  }
  // The strings did reach the page, as text, in several views.
  const views = new Set([...seen].map((s) => s.slice(0, s.indexOf(":<"))));
  for (const v of ["coach", "practices:tools"]) assert.ok(views.has(v), `${v} shows the poisoned text as text (seen in ${[...views].join(", ")})`);
});
