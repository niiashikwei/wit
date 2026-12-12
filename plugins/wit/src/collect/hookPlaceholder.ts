/**
 * How a hook recorded only by its place ("command hook 3") is kept on its run: the place, and the
 * timeout when Claude Code gave one. Pure, so the parser can use it (hookNames.ts names such runs).
 */

/** What Claude Code writes where a hook's command should be. */
const COMMAND = /^command hook (\d+)$/;
/** A run's trigger when it was recorded that way: the place, and the timeout when there was one. */
const TRIGGER = /^command hook (\d+)(?: \(timeout (\d+) ms\))?$/;

/** The trigger for a hook recorded only by its place, or null for a real command. */
export function formatPlaceholder(command: unknown, timeoutMs?: unknown): string | null {
  if (typeof command !== "string" || !COMMAND.test(command.trim())) return null;
  return `${command.trim()}${typeof timeoutMs === "number" ? ` (timeout ${timeoutMs} ms)` : ""}`;
}

/** The place and timeout a placeholder trigger holds, or null when it isn't one. */
export function parsePlaceholder(trigger: string | null): { n: number; timeoutMs: number | null } | null {
  const m = trigger?.match(TRIGGER);
  return m ? { n: Number(m[1]), timeoutMs: m[2] ? Number(m[2]) : null } : null;
}
