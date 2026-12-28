export interface Repository<T> {
  save(entity: T): Promise<void>;
  byId(id: string): Promise<T | null>;
}
