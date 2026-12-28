import type { Redis } from "ioredis";

export interface Lock {
  acquire(name: string, ttlMs: number): Promise<boolean>;
  release(name: string): Promise<void>;
  extend(name: string, ttlMs: number): Promise<boolean>;
}

export class RedisLock implements Lock {
  constructor(private readonly redis: Redis, private readonly owner: string) {}

  async acquire(name: string, ttlMs: number): Promise<boolean> {
    return (await this.redis.set(`lock:${name}`, this.owner, "PX", ttlMs, "NX")) === "OK";
  }

  async release(name: string): Promise<void> {
    if ((await this.redis.get(`lock:${name}`)) === this.owner) await this.redis.del(`lock:${name}`);
  }

  async extend(name: string, ttlMs: number): Promise<boolean> {
    throw new Error("extend: not implemented");
  }
}

export class ProcessLock implements Lock {
  private readonly held = new Set<string>();

  async acquire(name: string): Promise<boolean> {
    if (this.held.has(name)) return false;
    this.held.add(name);
    return true;
  }

  async release(name: string): Promise<void> {
    this.held.delete(name);
  }

  async extend(): Promise<boolean> {
    return true;
  }
}
