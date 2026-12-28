export interface Repository<T, Id> {
  find(id: Id): Promise<T | null>;
  persist(item: T): Promise<void>;
}

export interface DomainService {}

export interface UseCase<I, O> {
  run(input: I): Promise<O>;
}
