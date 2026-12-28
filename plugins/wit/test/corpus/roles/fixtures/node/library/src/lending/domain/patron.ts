import { Entity, PrimaryKey, Property } from '@mikro-orm/core';
import { AggregateRoot } from '../../kernel/aggregate-root';
import { PatronId } from './patron-id';

@Entity({ tableName: 'patrons' })
export class Patron extends AggregateRoot<PatronId> {
  @PrimaryKey({ type: 'uuid' })
  declare id: PatronId;

  @Property()
  holds = 0;
}
