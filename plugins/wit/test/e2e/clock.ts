/**
 * Test-only preload for the e2e server and the answers it is checked against (node --import): Date.now()
 * and a no-argument new Date() (and Date() called as a function) return WIT_E2E_NOW, so every number
 * the dashboard shows is a known value. A Date with arguments is unchanged; timers and
 * performance.now() still run. Production code never loads this.
 */
import { NOW } from "./now.ts";

const RealDate = Date;
globalThis.Date = new Proxy(RealDate, {
  construct: (target, args, newTarget) => Reflect.construct(target, args.length ? args : [NOW], newTarget),
  apply: () => new RealDate(NOW).toString(),
  get: (target, key, receiver) => (key === "now" ? () => NOW : Reflect.get(target, key, receiver)),
});
