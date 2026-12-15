/**
 * Tool answers for the e2e checks, computed apart from the page and its server, in a child process
 * under the same frozen clock and store (node --import ./clock.ts answers.ts '<json>'): the argument is
 * a list of [tool, input]; it prints the answers in the same order as JSON.
 */
import { answer } from "../../src/surfaces/api.ts";

const asks = JSON.parse(process.argv[2] as string) as [string, Record<string, unknown>][];
const out = [];
for (const [name, input] of asks) out.push(await answer(name, input, { root: process.env.WIT_E2E_ROOT as string }));
process.stdout.write(JSON.stringify(out));
