import type { ContentSource, Entry, MediaStore } from "../api/plugin-api";

export class StubSource implements ContentSource {
  id = "stub";
  constructor(private readonly entries: Entry[]) {}
  async fetchEntries(): Promise<Entry[]> {
    return this.entries;
  }
  async fetchEntry(slug: string): Promise<Entry | null> {
    return this.entries.find((e) => e.slug === slug) ?? null;
  }
  async publish(): Promise<void> {
    throw new Error("not implemented");
  }
  async unpublish(): Promise<void> {
    throw new Error("not implemented");
  }
}

export class RecordingMedia implements MediaStore {
  readonly uploads: string[] = [];
  async upload(name: string): Promise<string> {
    this.uploads.push(name);
    return name;
  }
  url(id: string): string {
    return `/m/${id}`;
  }
  async remove(): Promise<void> {}
  async transform(): Promise<string> {
    throw new Error("not implemented");
  }
}
