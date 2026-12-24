/**
 * Tool answers for the e2e checks, computed apart from the page and its server, in a child process
 * under the same frozen clock and store (node --import ./clock.ts answers.ts '<json>'): the argument is
 * a list of [tool, input]; it prints the answers in the same order as JSON. It runs with
 * WIT_HISTORY_FILL=complete (answersFor sets it) and answers once History has filled to the end.
 */
import { settled } from "../../src/collect/ensure.ts";
import { answer, project, refreshSdlc } from "../../src/surfaces/api.ts";

type Ask = (name: string, input: Record<string, unknown>, opts: { root: string }) => unknown;

/** Each [tool, input]'s answer for `root`, asked in order once the SDLC read has started History's fill in-process and it has ended. */
export async function answerAll(asks: [string, Record<string, unknown>][], root: string, ask: Ask = answer): Promise<unknown[]> {
  const p = project(root);
  refreshSdlc(p);
  await settled(p.root);
  const out = [];
  for (const [name, input] of asks) out.push(await ask(name, input, { root }));
  return out;
}

if (import.meta.main) process.stdout.write(JSON.stringify(await answerAll(JSON.parse(process.argv[2] as string), process.env.WIT_E2E_ROOT as string)));
