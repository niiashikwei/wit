export abstract class AggregateRoot<Id> {
  private events: object[] = [];

  protected constructor(readonly id: Id) {}

  protected record(event: object): void {
    this.events.push(event);
  }

  pullEvents(): object[] {
    const out = this.events;
    this.events = [];
    return out;
  }
}
