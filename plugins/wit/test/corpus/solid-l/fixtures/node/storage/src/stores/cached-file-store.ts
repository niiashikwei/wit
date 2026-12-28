import { FileStore } from "./file-store";

export class CachedFileStore extends FileStore {
  private readonly cache = new Map<string, Buffer>();

  override async read(name: string): Promise<Buffer> {
    const hit = this.cache.get(name);
    if (hit) return hit;
    const data = await super.read(name);
    this.cache.set(name, data);
    return data;
  }

  override async delete(name: string): Promise<void> {
    this.cache.delete(name);
    return super.delete(name);
  }
}

export class TempFileStore extends FileStore {
  /** Nothing to release: the OS clears the temp folder. */
  dispose(): void {}

  sweep(): void {
    throw new NotImplementedError("sweep");
  }
}

class NotImplementedError extends Error {}
