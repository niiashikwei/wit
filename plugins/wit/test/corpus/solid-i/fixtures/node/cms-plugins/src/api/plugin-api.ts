export class NotImplementedError extends Error {
  constructor(what = "operation") {
    super(`${what} is not implemented`);
  }
}

export interface ContentSource {
  id: string;
  fetchEntries(since?: Date): Promise<Entry[]>;
  fetchEntry(slug: string): Promise<Entry | null>;
  publish(entry: Entry): Promise<void>;
  unpublish(slug: string): Promise<void>;
}

export interface MediaStore {
  upload(name: string, bytes: Uint8Array): Promise<string>;
  url(id: string, width?: number): string;
  remove(id: string): Promise<void>;
  transform(id: string, ops: string[]): Promise<string>;
}

export interface AuthProvider {
  login(user: string, password: string): Promise<string>;
  logout(token: string): Promise<void>;
  refresh(token: string): Promise<string>;
  currentUser(token: string): Promise<{ id: string; roles: string[] } | null>;
}

export interface Webhooks {
  subscribe(url: string, events: string[]): string;
  unsubscribe(id: string): void;
  deliver(event: string, payload: unknown): Promise<number>;
}

export type Entry = { slug: string; title: string; body: string; updatedAt: Date };
