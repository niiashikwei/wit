export abstract class Entity<P> {
  protected constructor(protected readonly props: P, readonly id: string) {}
}

export abstract class AggregateRoot<P> extends Entity<P> {
  private readonly events: unknown[] = [];
  protected record(event: unknown) {
    this.events.push(event);
  }
}

export abstract class ValueObject<P> {
  protected constructor(protected readonly props: P) {}
}

export interface IDomainService {}

export interface IApplicationService<I, O> {
  execute(input: I): Promise<O>;
}
