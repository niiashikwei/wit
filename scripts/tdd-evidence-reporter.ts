// node --test reporter for scripts/tdd-evidence.ts: one JSON line per finished test (names and outcome only, no output or errors).
type Event = { type: string; data: { name: string; nesting: number; file?: string; skip?: unknown; todo?: unknown; details?: { type?: string } } };

export default async function* reporter(source: AsyncIterable<Event>): AsyncGenerator<string> {
  for await (const e of source) {
    if (e.type !== "test:pass" && e.type !== "test:fail") continue;
    const d = e.data;
    yield JSON.stringify({ type: e.type, name: d.name, nesting: d.nesting, file: d.file ?? "", kind: d.details?.type ?? "test", skip: Boolean(d.skip), todo: Boolean(d.todo) }) + "\n";
  }
}
