export interface BlobStore {
  put(key: string, data: Uint8Array): Promise<void>;
  get(key: string): Promise<Uint8Array | undefined>;
  delete(key: string): Promise<void>;
  list(prefix: string): Promise<string[]>;
}

export interface Cache<V> {
  get(key: string): V | undefined;
  set(key: string, value: V, ttlMs?: number): void;
  invalidate(key: string): void;
  clear(): void;
}

export interface JobQueue<T> {
  enqueue(item: T): Promise<void>;
  dequeue(): Promise<T | undefined>;
  peek(): Promise<T | undefined>;
  size(): Promise<number>;
}

export interface Logger {
  debug(message: string): void;
  info(message: string): void;
  warn(message: string): void;
  error(message: string, cause?: unknown): void;
}

export interface Mailer {
  send(to: string, subject: string, body: string): Promise<void>;
  sendBulk(to: string[], subject: string, body: string): Promise<void>;
  verifyAddress(address: string): Promise<boolean>;
}

export interface ReadableRepository<T> {
  findById(id: string): Promise<T | null>;
  findAll(): Promise<T[]>;
  count(): Promise<number>;
}

export interface Repository<T> extends ReadableRepository<T> {
  save(entity: T): Promise<void>;
  remove(id: string): Promise<void>;
}
