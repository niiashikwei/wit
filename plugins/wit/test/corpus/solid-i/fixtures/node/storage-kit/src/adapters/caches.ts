import { createClient, type RedisClientType } from "redis";
import type { Cache } from "../ports";

type Entry<V> = { value: V; expires: number };

export class LruCache<V> implements Cache<V> {
  private readonly entries = new Map<string, V>();
  constructor(private readonly capacity = 500) {}

  get(key: string): V | undefined {
    const v = this.entries.get(key);
    if (v !== undefined) {
      this.entries.delete(key);
      this.entries.set(key, v);
    }
    return v;
  }

  set(key: string, value: V): void {
    this.entries.delete(key);
    this.entries.set(key, value);
    if (this.entries.size > this.capacity) this.entries.delete(this.entries.keys().next().value!);
  }

  invalidate(key: string): void {
    this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
  }
}

export class TtlCache<V> implements Cache<V> {
  private readonly entries = new Map<string, Entry<V>>();
  constructor(private readonly defaultTtlMs = 60_000, private readonly now = () => Date.now()) {}

  get(key: string): V | undefined {
    const e = this.entries.get(key);
    if (!e || e.expires < this.now()) return undefined;
    return e.value;
  }

  set(key: string, value: V, ttlMs = this.defaultTtlMs): void {
    this.entries.set(key, { value, expires: this.now() + ttlMs });
  }

  invalidate(key: string): void {
    this.entries.delete(key);
  }

  clear(): void {}
}

export class NoopCache implements Cache<unknown> {
  get(_key: string): unknown {
    return undefined;
  }
  set(): void {}
  invalidate(): void {}
  clear(): void {}
}

export class RedisCache<V> implements Cache<V> {
  private readonly local = new Map<string, V>();
  private readonly client: RedisClientType = createClient();

  get(key: string): V | undefined {
    return this.local.get(key);
  }

  set(key: string, value: V, ttlMs?: number): void {
    this.local.set(key, value);
    void this.client.set(key, JSON.stringify(value), ttlMs ? { PX: ttlMs } : undefined);
  }

  invalidate(key: string): void {
    throw new Error("Method not implemented.");
  }

  clear(): void {
    this.local.clear();
    void this.client.flushDb();
  }
}
