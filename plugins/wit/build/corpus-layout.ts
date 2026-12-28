/**
 * The corpus layout (DEF-6, plan §Accuracy): what a detector family's held-out corpus,
 * `test/corpus/<family>/`, must hold before its numbers mean anything. Its `expect.json` is
 * `{family, gate, positives: [{fixture, framework, key}], negatives: [{fixture, framework, what}]}`;
 * each family's gate and frameworks are its row of `FAMILIES`, which holds every row of the release
 * notes' leaf tables, so a corpus can't choose an easier gate or leave out a framework. Verify runs
 * `corpusProblems` on every sealed corpus (`verifyCorpora` in seal.ts); the gate it feeds is accuracy.ts.
 */
import { type CorpusExpect, distinctNegatives, type GateKind, PROXY } from "./accuracy.ts";

/** The labels a corpus of each gate needs: in all, and of each framework (positives and negatives alike). */
export const CORPUS_SIZE = { detector: { positives: 160, negatives: 150 }, proxy: { positives: PROXY.labels, negatives: PROXY.labels }, perFramework: 10 } as const;

/** Each detector family's gate and the frameworks or stacks its corpus covers (`docs/releases/2.14.md`, the leaf table). */
export const FAMILIES: Record<string, { gate: GateKind; frameworks: string[] }> = {
  sql: { gate: "detector", frameworks: ["postgres", "mysql", "sqlite", "sqlserver"] },
  prisma: { gate: "detector", frameworks: ["prisma"] },
  openapi: { gate: "detector", frameworks: ["openapi3-yaml", "openapi3-json", "swagger2"] },
  "endpoints-node": { gate: "detector", frameworks: ["express", "fastify", "hono", "koa", "nestjs"] },
  "endpoints-python": { gate: "detector", frameworks: ["fastapi", "flask", "django"] },
  "endpoints-jvm": { gate: "detector", frameworks: ["spring"] },
  "endpoints-dotnet": { gate: "detector", frameworks: ["aspnet-controllers", "aspnet-minimal"] },
  "endpoints-go": { gate: "detector", frameworks: ["gin", "nethttp"] },
  "models-python": { gate: "detector", frameworks: ["django", "sqlalchemy"] },
  "models-node": { gate: "detector", frameworks: ["typeorm"] },
  "models-jvm": { gate: "detector", frameworks: ["jpa"] },
  "models-dotnet": { gate: "detector", frameworks: ["efcore"] },
  "migrations-python": { gate: "detector", frameworks: ["alembic", "django"] },
  "migrations-dotnet": { gate: "detector", frameworks: ["efcore"] },
  liquibase: { gate: "detector", frameworks: ["xml", "yaml"] },
  roles: { gate: "detector", frameworks: ["node", "python", "jvm", "dotnet"] },
  "roles-likely": { gate: "proxy", frameworks: ["node", "python", "jvm", "dotnet"] },
  "solid-l": { gate: "proxy", frameworks: ["node", "python", "jvm", "dotnet"] },
  "solid-i": { gate: "proxy", frameworks: ["node", "python", "jvm", "dotnet"] },
  actions: { gate: "detector", frameworks: ["github-actions"] },
  dockerfile: { gate: "detector", frameworks: ["dockerfile"] },
  compose: { gate: "detector", frameworks: ["compose-spec", "compose-legacy"] },
  terraform: { gate: "detector", frameworks: ["aws", "azurerm", "google"] },
  kubernetes: { gate: "detector", frameworks: ["kubernetes"] },
};

type Label = Record<string, unknown>;
const FIELDS = { positive: ["fixture", "framework", "key"], negative: ["fixture", "framework", "what"] } as const;

/**
 * What breaks the corpus layout in a family's folder, given its parsed `expect.json` and every file in
 * the folder (relative to it): a family with no row in `families`, or a gate other than its row's; a label
 * that isn't an object or lacks a non-empty fixture, framework, key (positives) or what (negatives); the
 * counts the family's gate needs, in all and for each framework its row names or its labels use, with a
 * negative listed twice in one fixture with the same `what` counted once; labels whose fixture (a file or
 * folder under `fixtures/`) is missing; a positive's key named twice in one fixture or naming its file
 * (a match key never includes the file); and any file no label covers.
 */
export function corpusProblems(family: string, expect: unknown, files: string[], families = FAMILIES): string[] {
  const out: string[] = [];
  const say = (why: string) => out.push(`${family}: ${why}`);
  if (typeof expect !== "object" || expect === null) return [`${family}: expect.json is not an object`];
  const e = expect as Partial<CorpusExpect>;
  const row = families[family];
  if (e.family !== family) say(`expect.json names family ${e.family}`);
  if (!row) say("no row of the family table (FAMILIES in build/corpus-layout.ts) names it");
  if (row && e.gate !== row.gate) say(`expect.json's gate is ${JSON.stringify(e.gate)}, not the "${row.gate}" a ${family} corpus takes`);
  else if (!row && e.gate !== "detector" && e.gate !== "proxy") say(`expect.json's gate is "detector" or "proxy", not ${JSON.stringify(e.gate)}`);
  if (!Array.isArray(e.positives) || !Array.isArray(e.negatives)) return (say("expect.json needs positives and negatives lists"), out);

  const valid = <L>(kind: keyof typeof FIELDS, list: unknown[]): L[] =>
    list.filter((l, i) => {
      if (typeof l !== "object" || l === null) return (say(`${kind} ${i} is not an object`), false);
      const missing = FIELDS[kind].filter((f) => typeof (l as Label)[f] !== "string" || !(l as Label)[f]);
      missing.forEach((f) => say(`${kind} ${i} has no ${f}`));
      return !missing.length;
    }) as L[];
  const positives = valid<CorpusExpect["positives"][number]>("positive", e.positives);
  const listed = valid<CorpusExpect["negatives"][number]>("negative", e.negatives);
  const negatives = distinctNegatives(listed);

  const gate = row?.gate ?? e.gate;
  const need = CORPUS_SIZE[gate === "proxy" ? "proxy" : "detector"];
  const several = negatives.length < listed.length ? `distinct negatives (${listed.length} listed)` : "negatives";
  if (positives.length < need.positives) say(`${positives.length} positives, of the ${need.positives} a ${gate} corpus needs`);
  if (negatives.length < need.negatives) say(`${negatives.length} ${several}, of the ${need.negatives} a ${gate} corpus needs`);
  const per = new Map<string, [number, number]>((row?.frameworks ?? []).map((fw) => [fw, [0, 0]]));
  for (const p of positives) (per.get(p.framework) ?? per.set(p.framework, [0, 0]).get(p.framework)!)[0]++;
  for (const n of negatives) (per.get(n.framework) ?? per.set(n.framework, [0, 0]).get(n.framework)!)[1]++;
  for (const [fw, [p, n]] of per)
    if (p < CORPUS_SIZE.perFramework || n < CORPUS_SIZE.perFramework) say(`${fw} has ${p} positives and ${n} negatives, of the ${CORPUS_SIZE.perFramework} each framework needs`);

  const fixtures = files.filter((f) => f.startsWith("fixtures/"));
  const exists = (fixture: string) => fixtures.some((f) => f === fixture || f.startsWith(`${fixture}/`));
  const placed = (fixture: string) => {
    if (!fixture.startsWith("fixtures/")) return (say(`${fixture} is not under fixtures/`), false);
    if (!exists(fixture)) say(`${fixture} is labelled but missing`);
    return true;
  };
  const keys = new Set<string>();
  for (const p of positives) {
    if (!placed(p.fixture)) continue;
    if (keys.has(`${p.fixture}\0${p.key}`)) say(`${p.fixture} labels ${p.key} twice`);
    keys.add(`${p.fixture}\0${p.key}`);
    if (p.key.includes(p.fixture.slice(p.fixture.lastIndexOf("/") + 1))) say(`the key ${p.key} names its fixture's file`);
  }
  for (const n of listed) placed(n.fixture);

  // A label with a fixture covers it even when it lacks another field (it is named above instead).
  const labelled = [...e.positives, ...e.negatives].map((l) => (l as Label | null)?.fixture).filter((f): f is string => typeof f === "string" && f !== "");
  for (const f of [...files].sort()) {
    if (f === "expect.json" || f === "SEAL.json") continue;
    if (!f.startsWith("fixtures/")) say(`${f} is neither expect.json, SEAL.json nor a fixture`);
    else if (!labelled.some((l) => f === l || f.startsWith(`${l}/`))) say(`${f} is labelled by nothing`);
  }
  return out;
}
