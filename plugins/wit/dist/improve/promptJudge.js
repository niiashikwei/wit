/**
 * The on-demand judge: asks Claude (Haiku, through your own `claude` CLI login) to score one prompt
 * against a fixed rubric and write a better version. It runs only when you ask for it (the
 * dashboard's "Show a better version" or the wit_prompt_judge tool), never from a hook, and its
 * answer is cached for 24 hours so asking twice doesn't spend twice.
 */
import { spawnSync } from "node:child_process";

/** Runs the judge's prompt and returns what Claude printed. Tests pass their own. */
                                                    

export const RUBRIC = `You are a prompt-writing coach for Claude Code. Score the user's prompt from 0 to 100 on how well it sets Claude up to succeed, judged for its intent (exploring may be loose). Look for: context (files, symbols, errors), a success check (test or command, expected result), specificity (a concrete change and where), scope and constraints, examples or preferences, and a length that fits the task.
Reply with only one JSON object and nothing else:
{"score": <0-100>, "strength": "<one specific thing done well>", "gap": "<the one most useful thing to add>", "rewrite": "<the prompt rewritten with the smallest change that closes the gap; keep the author's words>"}`;

/** The judge's reply, allowed for in every estimate: output tokens, priced once, at the output rate. */
export const REPLY_TOKENS = 300;
/** Roughly the tokens sent for one judging: the rubric and the prompt at about 4 characters a token. */
export const sentTokens = (text        ) => Math.ceil((RUBRIC.length + text.length) / 4);
/** Roughly how many tokens one judging costs: rubric and prompt in, a short answer out. */
export const estimateTokens = (text        ) => sentTokens(text) + REPLY_TOKENS;

/** `claude -p --model haiku` (or another model), the prompt on stdin; throws when the CLI is missing or fails. */
export function claudeRunner(input        , bin = process.env.WIT_CLAUDE_BIN || "claude", model = "haiku")         {
  const r = spawnSync(bin, ["-p", "--model", model], { input, encoding: "utf8", timeout: 120_000, maxBuffer: 1 << 20 });
  if (r.error) throw new Error(`Couldn't run ${bin}: ${r.error.message}. Install Claude Code and sign in to use the judge.`);
  if (r.status !== 0) throw new Error(`${bin} exited with ${r.status}: ${String(r.stderr).trim().slice(0, 200)}`);
  return r.stdout;
}

let runner              = claudeRunner;
/** Swaps the runner (tests); with none, back to the real CLI. */
export function setJudgeRunner(r              )       {
  runner = r ?? claudeRunner;
}

                         
                
                   
              
                  
 

/**
 * Asks the judge about one prompt and returns what it printed, unread. It throws when the judge
 * could not be run at all; once it returns, the model has answered and the asking has been paid for.
 */
export function askJudge(text        , intent        )         {
  return runner(`${RUBRIC}\n\nIntent: ${intent}\n\nPrompt:\n<<<\n${text}\n>>>`);
}

/** Reads the judge's answer; throws when it isn't the JSON the rubric asks for. */
export function parseJudged(out        )         {
  const json = out.match(/\{[\s\S]*\}/)?.[0];
  let v                         ;
  try {
    v = JSON.parse(json ?? "");
  } catch {
    throw new Error("The judge didn't answer with JSON; try again.");
  }
  const str = (x         ) => (typeof x === "string" ? x.trim().slice(0, 4000) : "");
  const score = Number(v.score);
  if (!Number.isFinite(score) || !str(v.rewrite)) throw new Error("The judge's answer was incomplete; try again.");
  return { score: Math.max(0, Math.min(100, Math.round(score))), strength: str(v.strength), gap: str(v.gap), rewrite: str(v.rewrite) };
}
