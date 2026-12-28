import { NotImplementedError, type ContentSource, type Entry } from "../api/plugin-api.js";

export class MarkdownFolderSource implements ContentSource {
  id = "markdown-folder";
  constructor(private readonly files: Map<string, string>) {}

  async fetchEntries(): Promise<Entry[]> {
    return [...this.files.keys()].map((slug) => this.parse(slug));
  }

  async fetchEntry(slug: string): Promise<Entry | null> {
    return this.files.has(slug) ? this.parse(slug) : null;
  }

  async publish(entry: Entry): Promise<void> {
    throw new NotImplementedError("publish");
  }

  async unpublish(slug: string): Promise<void> {
    throw new NotImplementedError("unpublish");
  }

  private parse(slug: string): Entry {
    const text = this.files.get(slug) ?? "";
    const [title = slug, ...rest] = text.split("\n");
    return { slug, title: title.replace(/^#\s*/, ""), body: rest.join("\n"), updatedAt: new Date(0) };
  }
}

export class HeadlessCmsSource implements ContentSource {
  id = "headless";
  constructor(private readonly base: string, private readonly token: string) {}
  async fetchEntries(since?: Date): Promise<Entry[]> {
    const res = await fetch(`${this.base}/entries${since ? `?since=${since.toISOString()}` : ""}`, { headers: { authorization: `Bearer ${this.token}` } });
    return (await res.json()) as Entry[];
  }
  async fetchEntry(slug: string): Promise<Entry | null> {
    const res = await fetch(`${this.base}/entries/${slug}`);
    return res.status === 404 ? null : ((await res.json()) as Entry);
  }
  async publish(entry: Entry): Promise<void> {
    await fetch(`${this.base}/entries/${entry.slug}`, { method: "PUT", body: JSON.stringify(entry) });
  }
  async unpublish(slug: string): Promise<void> {
    await fetch(`${this.base}/entries/${slug}`, { method: "DELETE" });
  }
}
