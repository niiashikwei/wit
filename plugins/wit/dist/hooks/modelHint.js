/**
 * The live model hint (opt-in, WIT_MODEL_HINT=on): one line when a light question goes to a
 * strong model. Cheap regexes only, no store, so the UserPromptSubmit hook stays fast. The full
 * verdict, from what the task actually did, is in the Coach and `wit_model_fit`.
 */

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
