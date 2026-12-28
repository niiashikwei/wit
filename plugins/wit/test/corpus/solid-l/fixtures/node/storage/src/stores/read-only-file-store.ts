import { NotImplementedError } from "../errors/not-implemented";
import { FileStore } from "./file-store";

/** A store over a mounted snapshot: reads work, everything else is refused. */
export class ReadOnlyFileStore extends FileStore {
  override async write(_name: string, _data: Buffer): Promise<void> {
    throw new NotImplementedError("write on a read-only store");
  }

  override async delete(name: string): Promise<void> {
    throw new Error(`Not supported: ${name} lives on a read-only store`);
  }

  override async rename(_from: string, _to: string): Promise<void> {
    throw new NotImplementedError("rename");
  }

  /** Hidden files are an implementation detail of the snapshot tool. */
  override async list() {
    const all = await super.list();
    return all.filter((f) => !f.name.startsWith("."));
  }

  protected cleanup(): void {}
}
