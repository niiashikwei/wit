/**
 * The live model hint (opt-in, WIT_MODEL_HINT=on): one line when a light question goes to a
 * strong model. Cheap regexes only, no store, so the UserPromptSubmit hook stays fast. The full
 * verdict, from what the task actually did, is in the Coach and `wit_model_fit`.
 */
import { closeSync, fstatSync, openSync, readSync } from "node:fs";

/** The strong families a light question doesn't need (hooks load no other module, so not pricing.ts). */
const STRONG                     = [[/fable|mythos/i, "Fable"], [/opus/i, "Opus"]];

const ASK = /^\s*(what|why|how|where|which|who|when|is|are|does|do|did|can|could|should|would|explain|show me|tell me|list)\b/i;
const WORK = /\b(implement|refactor|fix|build|add|migrat|rewrit|debug|deploy|creat|writ|updat|chang|renam|remov|delet|test)\w*/i;

/** A short question that asks for no change: the kind Haiku answers as well as Opus. */
export function lightAsk(prompt        )          {
  const n = prompt.split(/\s+/).filter(Boolean).length;
  return n <= 40 && ASK.test(prompt) && !WORK.test(prompt);
}

/** The hint for a prompt on a model, or null when the model suits it (or isn't known). */
export function modelHint(prompt        , model                           )                {
  const strong = STRONG.find(([re]) => re.test(String(model ?? "")));
  if (!strong || !lightAsk(prompt)) return null;
  return `Wit: a light question on ${strong[1]}; /model haiku would do it (or ask the \`scout\` agent).`;
}

/**
 * The model a session is on now, from the end of its transcript (at most the last `bytes`): the
 * later of the last reply's model and a `/model` switch ("Set model to … (claude-…)"). Null when
 * neither is there or the file can't be read. Reads one small slice, so it fits the hook budget.
 */
export function latestModel(transcript         , bytes = 65_536)                {
  if (typeof transcript !== "string" || !transcript) return null;
  let text        ;
  try {
    const fd = openSync(transcript, "r");
    try {
      const size = fstatSync(fd).size;
      const buf = Buffer.alloc(Math.min(bytes, size));
      readSync(fd, buf, 0, buf.length, size - buf.length);
      text = buf.toString("utf8");
    } finally {
      closeSync(fd);
    }
  } catch {
    return null;
  }
  let best                          = null;
  for (const m of text.matchAll(/"model"\s*:\s*"(claude-[\w.-]+)"/g)) best = [m.index , m[1] ];
  for (const m of text.matchAll(/Set model to [^\n"]*?\((claude-[\w.\-[\]]+)\)/g)) if (!best || m.index  > best[0]) best = [m.index , m[1] ];
  return best ? best[1] : null;
}
