/**
 * wit_briefing's contract answers (OVER-1), computed apart in a child process under the same frozen
 * clock and store as answers.ts (node --import ./clock.ts briefing-answers.ts): the 8 KB answer, the
 * briefing in full, each item's drill answered by the tool its `open` names, and the store's prompt
 * texts and commit authors, which must never reach the briefing. Prints them as JSON.
 */
import { answer, briefingFull, project } from "../../src/surfaces/api.ts";

const root = process.env.WIT_E2E_ROOT as string;
const compact = await answer("wit_briefing", {}, { root });
const p = project(root);
const full = briefingFull(p, {}, Date.now());
const drills = [];
for (const x of full.items) drills.push({ id: x.id, tool: x.open.tool, metric: x.page.metric, text: JSON.stringify(await answer(x.open.tool, x.open.args, { root })) });
const prompts = (p.db.prepare("select distinct text from prompts where length(text) >= 12").all() as { text: string }[]).map((r) => r.text);
const authors = (p.db.prepare("select distinct author from commits where author is not null").all() as { author: string }[]).map((r) => r.author);
process.stdout.write(JSON.stringify({ compact, full, drills, prompts, authors }));
