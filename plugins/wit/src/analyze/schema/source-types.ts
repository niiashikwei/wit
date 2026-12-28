// What the schema replay reads from a project (ARCH-35, plan §5 Detectors › Schema replay): namespaces
// of ordered migrations and the models beside them, the reader table's row shape, and `modelOps`, which
// every model reader shares. Each reader is in its own `sources-<tool>.ts`; `sources.ts` holds the table.
import type { Work } from "../code/tokenize.ts";
import type { ModelEntity } from "../modelTypes.ts";
import { type MigrationOrder, migrationOrder, type MigrationTool, type OrderFile } from "./order.ts";
import type { SchemaOp } from "./state.ts";

/** Something that may change the schema but wasn't read, or a migration the order couldn't place. */
export type Partly = { path: string; what: string; line?: number };
/** One migration: its path (its id), its operations in order, and what in it wasn't read. */
export type Migration = { id: string; ops: SchemaOp[]; partly: Partly[] };
/** A namespace, (tool, app or context), with its migrations in the tool's order and what the order couldn't read. */
export type NamespaceRead = { tool: string; context: string; migrations: Migration[]; partly: Partly[] };
/** The migration namespaces a model pairs with: these tools', in this context if one is named. */
export type Pair = { tools: string[]; context?: string };
/** Models of one framework and context, as operations that build their tables from nothing. */
export type ModelRead = { framework: string; context: string; pair: Pair; ops: SchemaOp[] };
export type SourceRead = { namespaces: NamespaceRead[]; models: ModelRead[] };

/** A model detector's rows as operations that build its tables from nothing, in the rows' order. */
export function modelOps(ents: ModelEntity[]): SchemaOp[] {
  return ents.map((e): SchemaOp =>
    e.kind === "table"
      ? { op: "table", table: e.table }
      : e.kind === "column"
        ? { op: "column", table: e.table, column: e.column!, type: null }
        : { op: "fk", table: e.table, columns: [e.column!], references: e.target!, refColumns: [] },
  );
}
export type SourceFile = { path: string; text: string };
/** A reader: which paths it claims, which texts it keeps (so a file that can't matter isn't held), and its read of every kept file. */
export type Reader = { id: string; claims: (path: string) => boolean; keeps: (text: string) => boolean; read: (files: SourceFile[], work: Work) => SourceRead };

/** A namespace's key, part of its entities' eids and display keys: `<tool>` or `<tool>:<context>`. */
export const nsKey = (ns: { tool: string; context: string }) => (ns.context ? `${ns.tool}:${ns.context}` : ns.tool);

/** Ordinal (UTF-16 code unit) comparison, as the order keys compare. */
export const ordinal = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
export const dirOf = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf("/")));
export const baseOf = (p: string) => p.slice(p.lastIndexOf("/") + 1);

/** Push onto the list `map` holds at `key`, making it when missing. */
export function push<K, V>(map: Map<K, V[]>, key: K, v: V): void {
  const xs = map.get(key);
  if (xs) xs.push(v);
  else map.set(key, [v]);
}

/**
 * The namespaces of one tool from its order: each ordered path is a migration of the namespace its
 * context names, with the operations and partly read items read from it; what the order reports is
 * partly read on its namespace, as is a file with operations the order didn't place ("unordered").
 * Namespaces come in the order their first migration or report does.
 */
export function namespacesOf(
  tool: string,
  order: MigrationOrder,
  contextOf: (path: string) => string,
  ops: Map<string, SchemaOp[]>,
  partly: Map<string, Partly[]>,
): NamespaceRead[] {
  const out = new Map<string, NamespaceRead>();
  const at = (path: string) => {
    const context = contextOf(path);
    return out.get(context) ?? out.set(context, { tool, context, migrations: [], partly: [] }).get(context)!;
  };
  const placed = new Set(order.order);
  for (const id of order.order) at(id).migrations.push({ id, ops: ops.get(id) ?? [], partly: partly.get(id) ?? [] });
  for (const p of order.partly) at(p.path).partly.push({ path: p.path, what: p.why });
  for (const path of new Set([...ops.keys(), ...partly.keys()])) if (!placed.has(path)) at(path).partly.push({ path, what: "unordered" });
  return [...out.values()];
}

/** A tool's order taken per namespace, so two namespaces' files never share a graph or a duplicate check. */
export function orderPer(tool: MigrationTool, files: SourceFile[], contextOf: (path: string) => string, work: Work): MigrationOrder {
  const groups = new Map<string, OrderFile[]>();
  for (const f of files) push(groups, contextOf(f.path), { path: f.path, head: f.text });
  const orders = [...groups.values()].map((g) => migrationOrder(tool, g, { work }));
  return { tool, order: orders.flatMap((o) => o.order), partly: orders.flatMap((o) => o.partly) };
}
