/**
 * Test-only preload for the e2e server and the answers it is checked against (node --import): Date.now()
 * and a no-argument new Date() (and Date() called as a function) return WIT_E2E_NOW, so every number
 * the dashboard shows is a known value. With WIT_E2E_CLOCK=running the clock starts at WIT_E2E_NOW and
 * runs on (NOW + the time since this file loaded, by performance.now()), so throttles, quiet windows
 * and cache lifetimes behave as in production while the numbers shown stay near the known ones. A Date
 * with arguments is unchanged; timers and performance.now() still run. Production code never loads this.
 */
import { NOW } from "./now.ts";

const mode = process.env.WIT_E2E_CLOCK || "fixed";
if (mode !== "fixed" && mode !== "running") throw new Error(`WIT_E2E_CLOCK is fixed or running, not ${mode}`);
const start = performance.now();
const now = mode === "running" ? () => NOW + Math.floor(performance.now() - start) : () => NOW;
const RealDate = Date;
globalThis.Date = new Proxy(RealDate, {
  construct: (target, args, newTarget) => Reflect.construct(target, args.length ? args : [now()], newTarget),
  apply: () => new RealDate(now()).toString(),
  get: (target, key, receiver) => (key === "now" ? now : Reflect.get(target, key, receiver)),
});
