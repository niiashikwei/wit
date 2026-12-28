import { Entity } from '../../kernel/entity';
import { ValueObject } from '../../kernel/value-object';

export class HoldId extends ValueObject<string> {}

export class Hold extends Entity<HoldId> {
  constructor(id: HoldId, readonly bookId: string, readonly till: Date) {
    super(id);
  }
}
