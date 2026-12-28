import type { SaveStorage, Serializer } from "../core/interfaces";

export type Snapshot = { tick: number; positions: Float32Array };

export class JsonSerializer<T> implements Serializer<T> {
  private readonly enc = new TextEncoder();
  private readonly dec = new TextDecoder();
  serialize(value: T): Uint8Array {
    return this.enc.encode(JSON.stringify(value));
  }
  deserialize(bytes: Uint8Array): T {
    return JSON.parse(this.dec.decode(bytes)) as T;
  }
}

export class BinarySerializer implements Serializer<Snapshot> {
  serialize(value: Snapshot): Uint8Array {
    const out = new Uint8Array(4 + value.positions.byteLength);
    new DataView(out.buffer).setUint32(0, value.tick);
    out.set(new Uint8Array(value.positions.buffer), 4);
    return out;
  }

  deserialize(bytes: Uint8Array): Snapshot {
    throw new Error("not implemented");
  }
}

export abstract class BaseStorage implements SaveStorage {
  protected abstract read(key: string): Promise<string | null>;
  protected abstract write(key: string, value: string | null): Promise<void>;
  abstract keys(): Promise<string[]>;

  load(slot: string): Promise<string | null> {
    return this.read(`save:${slot}`);
  }
  save(slot: string, data: string): Promise<void> {
    return this.write(`save:${slot}`, data);
  }
  delete(slot: string): Promise<void> {
    return this.write(`save:${slot}`, null);
  }
}

export class LocalStorageAdapter extends BaseStorage {
  protected async read(key: string): Promise<string | null> {
    return localStorage.getItem(key);
  }
  protected async write(key: string, value: string | null): Promise<void> {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  }
  async keys(): Promise<string[]> {
    return Object.keys(localStorage).filter((k) => k.startsWith("save:")).map((k) => k.slice(5));
  }
}

export class IndexedDbStorage implements SaveStorage {
  constructor(private readonly db: IDBDatabase) {}

  load(slot: string): Promise<string | null> {
    return new Promise((resolve) => {
      const req = this.db.transaction("saves").objectStore("saves").get(slot);
      req.onsuccess = () => resolve((req.result as string | undefined) ?? null);
    });
  }

  async save(slot: string, data: string): Promise<void> {
    this.db.transaction("saves", "readwrite").objectStore("saves").put(data, slot);
  }

  async delete(slot: string): Promise<void> {
    this.db.transaction("saves", "readwrite").objectStore("saves").delete(slot);
  }

  keys(): Promise<string[]> {
    throw new Error("TODO: not implemented");
  }
}
