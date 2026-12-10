/**
 * Aider's chat history: .aider.chat.history.md in the project, appended to as you work.
 * - "# aider chat started at 2026-07-21 10:26:01" opens a session (local time);
 * - "> Main model: …" (or "Model:", "Models:") names the model, its provider prefix dropped;
 * - "#### …" lines are what you typed, one prompt per run of them;
 * - "> Tokens: 12k sent, 1.3k cache write, 2.1k cache hit, 543 received." is a reply;
 * - "> Applied edit to <path>" and "> Commit <sha> …" are what Aider did.
 * Aider records no time for anything but a session's start, so events keep their order a
 * millisecond apart from it. Ids follow from that order, so reading the file again changes nothing.
 * Test runs aren't recorded with their outcome, so none are counted.
 */
import { editKind } from "../../../core/code.js";
                                              

const AIDER = "product:aider";
const START = /^# aider chat started at (\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)\s*$/;
const PROMPT = /^####(?: (.*))?$/;
const MODEL = /^> (?:Main model|Model|Models): (\S+)/;
const N = "([\\d.]+[kM]?)";
const TOKENS = new RegExp(`^> Tokens: ${N} sent(?:, ${N} cache write)?(?:, ${N} cache hit)?, ${N} received\\.`);
const APPLIED = /^> Applied edit to (.+?)\s*$/;
const COMMIT = /^> Commit [0-9a-f]{7,}\b/;
const RUN = /^\/(run|test)\b/;

/** "12k" is 12,000; "1.3M" is 1,300,000. */
function count(text                    )         {
  if (!text) return 0;
  const scale = text.endsWith("k") ? 1e3 : text.endsWith("M") ? 1e6 : 1;
  return Math.round(Number.parseFloat(text) * scale);
}

                
             
                
              
                       
                        
 

export function historyEvents(text        )                {
  const out                = [];
  let s              = null;
  let typed                  = null;

  const next = (o      ) => o.start + ++o.seq;
  const call = (o      , component        ) => {
    const at = next(o), id = `aider:${o.id}:${o.seq}`;
    o.events.push({ type: "call", call: { id, session: o.id, at, toolId: AIDER, component, ok: true, resultChars: 0 } });
    return { id, at };
  };
  const endPrompt = () => {
    const prompt = typed?.join("\n") ?? "";
    typed = null;
    if (!s || !prompt.trim()) return;
    s.events.push({ type: "prompt", session: s.id, at: next(s), chars: prompt.length, text: prompt });
    const run = prompt.match(RUN);
    if (run) call(s, run[1] );
  };
  const close = () => {
    endPrompt();
    if (s?.events.length) out.push(...s.events, { type: "session", session: { id: s.id, family: "aider", startedAt: s.start, endedAt: s.start + s.seq } });
  };

  for (const line of text.split("\n")) {
    const p = line.match(PROMPT);
    if (p) {
      (typed ??= []).push(p[1] ?? "");
      continue;
    }
    endPrompt();
    const started = line.match(START);
    if (started) {
      close();
      const start = new Date(`${started[1]}T${started[2]}`).getTime();
      s = Number.isNaN(start) ? null : { id: `aider-${started[1]}T${started[2]}`, start, seq: 0, model: null, events: [] };
      continue;
    }
    if (!s) continue;
    const model = line.match(MODEL), tokens = line.match(TOKENS), applied = line.match(APPLIED);
    if (model) s.model = model[1] .split("/").pop() ;
    else if (tokens) {
      const [sent, written, hit, received] = [tokens[1], tokens[2], tokens[3], tokens[4]].map(count)                                    ;
      const at = next(s);
      s.events.push({ type: "usage", usage: { session: s.id, messageId: `aider:${s.id}:${s.seq}`, at, model: s.model, input: Math.max(0, sent - written - hit), output: received, cacheRead: hit, cacheWrite: written, cacheWrite1h: 0, toolId: null } });
    } else if (applied) {
      const { id, at } = call(s, "edit");
      s.events.push({ type: "edit", edit: { id, session: s.id, at, path: applied[1] , kind: editKind(applied[1] ) } });
    } else if (COMMIT.test(line)) call(s, "commit");
  }
  close();
  return out;
}
