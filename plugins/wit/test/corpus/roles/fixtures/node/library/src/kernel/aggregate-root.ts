import { Entity } from './entity';

export abstract class AggregateRoot<Id = string> extends Entity<Id> {
  private changes: object[] = [];
  pull() {
    const out = this.changes;
    this.changes = [];
    return out;
  }
}
