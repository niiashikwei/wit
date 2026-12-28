// Schema replay (ARCH-35, plan §5 Detectors › Schema replay): the schema at each commit, from each
// namespace's migrations replayed in its tool's order. Pure: it is fed each commit's changed files and
// answers what that commit changed.
//
// - **Incremental.** A namespace whose migrations still begin with the ones applied, each reading the
//   same, applies only the new ones. One placed before them ("out of order"), an applied one edited (its
//   operations read differently) or removed re-replays that namespace from nothing, with Data events
//   only for drops no migration of that id in that namespace was reported making before (keyed by
//   namespace, migration and drop, held by the replayer, so a namespace that leaves and comes back
//   reports none again).
// - **Partly read.** Unreadable operations never apply, so never drop; after a partly read re-replay,
//   what the earlier state had and no readable operation removed is carried (`carry`).
// - **Source of truth.** Migrations are authoritative. A model counts only when no namespace of the
//   tools it pairs with exists, as its own namespace (tool = its framework). Paired with exactly one
//   namespace that isn't partly read, a disagreement between them is reported, names compared without
//   schema or case; paired with several, it is set aside.
// - **Schema changed** means the entities (tables and columns, `state.ts`) differ from the commit
//   before's. A step is returned when anything differs: entities, Data events, re-replays, what is
//   partly read or the disagreements.
// - **Cost.** A commit re-reads only the reader rows (`sources.ts`) its changes touch, each over the
//   files of that row it holds; a namespace applies only what is new unless it re-replays.
import type { Work } from "../code/tokenize.ts";
import { type ModelRead, type NamespaceRead, nsKey, ordinal, type Partly, type SourceRead } from "./source-types.ts";
import { READERS } from "./sources.ts";
import { applyOp, carry, emptyState, entitiesOf, type SchemaEntity, type SchemaOp, type SchemaState } from "./state.ts";

export type { SchemaEntity } from "./state.ts";
/** A file a commit changed: its new text, or null when it was deleted. */
export type SchemaChange = { path: string; text: string | null };
export type SchemaCommit = { pos: number; changes: SchemaChange[] };
/** A destructive migration, named, with its drops. */
export type DataEvent = { kind: "destructive"; namespace: string; migration: string; drops: string[] };
export type Replayed = { namespace: string; why: "out of order" | "edited" | "removed" };
export type PartlyNote = { namespace: string; items: Partly[] };
export type Disagreement = { namespace: string; models: string; onlyInModels: string[]; onlyInMigrations: string[] };
export type SchemaStep = {
  pos: number;
  schemaChanged: boolean;
  added: SchemaEntity[];
  changed: SchemaEntity[];
  removed: SchemaEntity[];
  events: DataEvent[];
  replayed: Replayed[];
  /** What is partly read at this commit, and the disagreements: both in full, as they stand. */
  partly: PartlyNote[];
  disagreements: Disagreement[];
};
export type SchemaReplayer = { step: (c: SchemaCommit) => SchemaStep | null; entities: () => SchemaEntity[] };

type Applied = { id: string; sig: string };
/** A namespace as applied: its migrations and its state. */
type Run = { applied: Applied[]; state: SchemaState };

const sigOf = (m: NamespaceRead["migrations"][number]) => JSON.stringify([m.ops, m.partly]);
const isPartly = (ns: NamespaceRead) => ns.partly.length > 0 || ns.migrations.some((m) => m.partly.length > 0);

/** Why `applied` can't be extended by `now`: an applied migration is gone, reads differently, or something came before it. */
function whyReplayed(applied: Applied[], now: Applied[]): Replayed["why"] {
  const sig = new Map(now.map((a) => [a.id, a.sig]));
  if (applied.some((a) => !sig.has(a.id))) return "removed";
  return applied.some((a) => sig.get(a.id) !== a.sig) ? "edited" : "out of order";
}

/** Names as a disagreement compares them: lowercased, a table's schema dropped. */
function names(s: SchemaState): Set<string> {
  const out = new Set<string>();
  for (const t of s.tables.values()) {
    const table = t.name.slice(t.name.lastIndexOf(".") + 1).toLowerCase();
    out.add(table);
    for (const c of t.columns.values()) out.add(`${table}.${c.name.toLowerCase()}`);
  }
  return out;
}
const minus = (a: Set<string>, b: Set<string>) => [...a].filter((x) => !b.has(x)).sort(ordinal);

/** A model's state, built from its operations alone. */
function built(ops: SchemaOp[], work: Work): SchemaState {
  const s = emptyState();
  for (const o of ops) {
    work.n++;
    applyOp(s, o, "model");
  }
  return s;
}

type Paired = { ns: NamespaceRead; framework: string; ops: SchemaOp[] };

/**
 * Where each model counts: alone, as its own namespace (its framework, its context), when no namespace
 * of its tools exists; checked against the one namespace that does; set aside when several do. Models
 * of one namespace and framework are read together.
 */
function pairModels(models: ModelRead[], namespaces: NamespaceRead[]): { alone: Map<string, SchemaOp[]>; paired: Paired[] } {
  const alone = new Map<string, SchemaOp[]>();
  const paired = new Map<string, Paired>();
  for (const m of models) {
    const to = namespaces.filter((n) => m.pair.tools.includes(n.tool) && (m.pair.context === undefined || n.context === m.pair.context));
    if (to.length > 1) continue;
    const key = nsKey(to[0] ?? { tool: m.framework, context: m.context });
    let ops: SchemaOp[];
    if (to.length) {
      const p = paired.get(`${key}\0${m.framework}`) ?? { ns: to[0]!, framework: m.framework, ops: [] };
      paired.set(`${key}\0${m.framework}`, p);
      ops = p.ops;
    } else {
      ops = alone.get(key) ?? [];
      alone.set(key, ops);
    }
    for (const o of m.ops) ops.push(o);
  }
  return { alone, paired: [...paired.values()] };
}

/** What only the models have and what only the migrations have, unless they agree or the namespace is partly read. */
function disagreement(p: Paired, migrations: SchemaState, work: Work): Disagreement | null {
  if (isPartly(p.ns)) return null;
  const model = names(built(p.ops, work));
  const mig = names(migrations);
  const d = { namespace: nsKey(p.ns), models: p.framework, onlyInModels: minus(model, mig), onlyInMigrations: minus(mig, model) };
  return d.onlyInModels.length || d.onlyInMigrations.length ? d : null;
}

type Seen = Map<string, { e: SchemaEntity; sig: string }>;

/** The entities of `states`, each added to `out` when `before` lacks it and changed when its key or attrs differ; those `before` alone has are removed. */
function diff(before: Seen, states: [string, SchemaState][], out: SchemaStep, work: Work): Seen {
  const now: Seen = new Map();
  for (const [key, s] of states)
    for (const e of entitiesOf(key, s)) {
      work.n++;
      const sig = JSON.stringify([e.key, e.attrs]);
      const was = before.get(e.eid);
      if (!was) out.added.push(e);
      else if (was.sig !== sig) out.changed.push(e);
      now.set(e.eid, { e, sig });
    }
  for (const [eid, x] of before) if (!now.has(eid)) out.removed.push(x.e);
  return now;
}

/** A replayer that is fed each commit in order. */
export function schemaReplayer(opts: { work?: Work } = {}): SchemaReplayer {
  const work = opts.work ?? { n: 0 };
  const held = READERS.map(() => new Map<string, string>());
  const reads: SourceRead[] = READERS.map(() => ({ namespaces: [], models: [] }));
  let runs = new Map<string, Run>();
  /** Each drop a migration has been reported making (`namespace\0id\0drop`): kept across re-replays and a namespace leaving. */
  const reported = new Set<string>();
  let entities: Seen = new Map();
  let partlySig = "[]";
  let disagreeSig = "[]";

  /** Apply one namespace's migrations, incrementally when it can, into `next`; its events and re-replay go to the step. */
  function replay(ns: NamespaceRead, key: string, next: Map<string, Run>, step: Pick<SchemaStep, "events" | "replayed">): void {
    const now = ns.migrations.map((m) => ({ id: m.id, sig: sigOf(m) }));
    const run = runs.get(key);
    const extends_ = run !== undefined && run.applied.length <= now.length && run.applied.every((a, i) => a.id === now[i]!.id && a.sig === now[i]!.sig);
    const state = extends_ ? run.state : emptyState();
    ns.migrations.forEach((m, i) => {
      if (extends_ && i < run.applied.length) return;
      const drops: string[] = [];
      for (const o of m.ops) {
        work.n++;
        const d = applyOp(state, o, m.id);
        if (d !== null) drops.push(d);
      }
      // A drop is an event once, when its migration first makes it: an edit or re-replay names only what is new.
      const fresh = drops.filter((d) => !reported.has(`${key}\0${m.id}\0${d}`));
      for (const d of fresh) reported.add(`${key}\0${m.id}\0${d}`);
      if (fresh.length) step.events.push({ kind: "destructive", namespace: key, migration: m.id, drops: fresh });
    });
    if (run && !extends_) {
      step.replayed.push({ namespace: key, why: whyReplayed(run.applied, now) });
      if (isPartly(ns)) carry(run.state, state);
    }
    next.set(key, { applied: now, state });
  }

  function step(c: SchemaCommit): SchemaStep | null {
    const dirty = new Set<number>();
    for (const ch of c.changes)
      READERS.forEach((r, i) => {
        if (!r.claims(ch.path)) return;
        if (ch.text !== null && r.keeps(ch.text)) held[i]!.set(ch.path, ch.text);
        else if (!held[i]!.delete(ch.path)) return;
        dirty.add(i);
      });
    if (!dirty.size) return null;
    for (const i of dirty) {
      const files = [...held[i]!].map(([path, text]) => ({ path, text })).sort((a, b) => ordinal(a.path, b.path));
      reads[i] = files.length ? READERS[i]!.read(files, work) : { namespaces: [], models: [] };
    }
    const namespaces = reads.flatMap((r) => r.namespaces);
    const out: SchemaStep = { pos: c.pos, schemaChanged: false, added: [], changed: [], removed: [], events: [], replayed: [], partly: [], disagreements: [] };
    const next = new Map<string, Run>();
    for (const ns of namespaces) replay(ns, nsKey(ns), next, out);
    runs = next;

    const { alone, paired } = pairModels(reads.flatMap((r) => r.models), namespaces);
    const states: [string, SchemaState][] = [...runs].map(([k, r]) => [k, r.state]);
    for (const [key, ops] of alone) states.push([key, built(ops, work)]);
    for (const p of paired) {
      const d = disagreement(p, runs.get(nsKey(p.ns))!.state, work);
      if (d) out.disagreements.push(d);
    }
    for (const ns of namespaces)
      if (isPartly(ns)) out.partly.push({ namespace: nsKey(ns), items: [...ns.partly, ...ns.migrations.flatMap((m) => m.partly)] });

    entities = diff(entities, states, out, work);
    out.schemaChanged = out.added.length + out.changed.length + out.removed.length > 0;
    const p = JSON.stringify(out.partly);
    const d = JSON.stringify(out.disagreements);
    const notes = p !== partlySig || d !== disagreeSig;
    partlySig = p;
    disagreeSig = d;
    return out.schemaChanged || out.events.length || out.replayed.length || notes ? out : null;
  }

  return { step, entities: () => [...entities.values()].map((x) => x.e) };
}

/** Replay every commit in order: the steps where something changed, and the entities after the last. */
export function replaySchema(commits: SchemaCommit[], opts: { work?: Work } = {}): { steps: SchemaStep[]; entities: SchemaEntity[] } {
  const r = schemaReplayer(opts);
  const steps: SchemaStep[] = [];
  for (const c of commits) {
    const s = r.step(c);
    if (s) steps.push(s);
  }
  return { steps, entities: r.entities() };
}
