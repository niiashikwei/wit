import { promises as fs } from "node:fs";
import { join } from "node:path";

export interface StoredFile {
  name: string;
  size: number;
}

export class FileStore {
  constructor(protected readonly root: string) {}

  async read(name: string): Promise<Buffer> {
    return fs.readFile(join(this.root, name));
  }

  async write(name: string, data: Buffer): Promise<void> {
    await fs.mkdir(this.root, { recursive: true });
    await fs.writeFile(join(this.root, name), data);
  }

  async delete(name: string): Promise<void> {
    await fs.rm(join(this.root, name), { force: true });
  }

  async rename(from: string, to: string): Promise<void> {
    await fs.rename(join(this.root, from), join(this.root, to));
  }

  async list(): Promise<StoredFile[]> {
    const names = await fs.readdir(this.root);
    const out: StoredFile[] = [];
    for (const name of names) {
      const stat = await fs.stat(join(this.root, name));
      out.push({ name, size: stat.size });
    }
    return out;
  }
}
