/**
 * Shared steps for the cost-area browser tests (req-cost-*.spec.ts): open a view in Classic and wait
 * for every read to finish, ask the same tools the page asked (with the same input) apart from the
 * page, and read a section, a tile or a table the way a person sees it.
 */
import type { Locator, Page } from "@playwright/test";
import { answersFor, apiQuiet, openPage, settle, type Opened, type Suite } from "./fixtures.ts";

/** A view opened in Classic (details open when asked), once every read of Wit's API has finished. */
export async function view(S: Suite, hash: string): Promise<Opened> {
  const o = await openPage(S, hash, { paradigm: "classic" });
  await apiQuiet(o);
  await settle(o.page);
  return o;
}

/** The input the page last sent a tool (as the server parses its query string), or {} when it never asked. */
export function askedOf(o: Pick<Opened, "requests">, tool: string): Record<string, unknown> {
  const url = [...o.requests].reverse().find((u) => new URL(u).pathname === `/api/${tool}`);
  const input: Record<string, unknown> = {};
  if (url) for (const [k, v] of new URL(url).searchParams) if (v !== "") input[k] = v;
  return input;
}

/** The tools' answers to what the page asked, computed apart from the page (same store, same clock). */
export function answers<T = any>(S: Suite, o: Pick<Opened, "requests">, ...tools: string[]): [T, ...T[]] {
  return answersFor(S, tools.map((t) => [t, askedOf(o, t)])) as [T, ...T[]];
}

/** Text with its runs of white space made one space. */
export const squash = (s: string) => s.replace(/\s+/g, " ").trim();

/** A section of the details by its heading. */
export const sectionOf = (scope: Page | Locator, title: string | RegExp): Locator =>
  scope.locator("section").filter({ has: ("page" in scope && typeof scope.page === "function" ? (scope as Locator).page() : (scope as Page)).locator("h2").filter({ hasText: typeof title === "string" ? new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) : title }) }).first();

/** A tile's figure and small print, by its label. */
export async function kpi(scope: Locator, label: string): Promise<{ value: string; sub: string; status: string }> {
  const k = scope.locator(".kpi").filter({ has: scope.page().locator("span", { hasText: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) }) }).first();
  return { value: squash(await k.locator("b").innerText()), sub: squash((await k.locator("small").count()) ? await k.locator("small").innerText() : ""), status: (await k.getAttribute("class"))!.replace(/^kpi\s*/, "") };
}

/** A table's body rows as their cells' text. */
export const rowsOf = (table: Locator): Promise<string[][]> =>
  table.locator("tbody tr").evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll("th, td")].map((c) => (c as HTMLElement).innerText.replace(/\s+/g, " ").trim())));

/** The bars of an hbars list: each one's label and small print. */
export const barsOf = (scope: Locator): Promise<[string, string][]> =>
  scope.locator(".hb-top").evaluateAll((xs) => xs.map((x) => [(x.querySelector(".hb-l") as HTMLElement).innerText.trim(), (x.querySelector(".stamp") as HTMLElement).innerText.trim()] as [string, string]));
