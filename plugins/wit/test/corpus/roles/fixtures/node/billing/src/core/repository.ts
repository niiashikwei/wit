export interface IRepository<T, Id> {
  byId(id: Id): Promise<T | undefined>;
  save(item: T): Promise<void>;
}
