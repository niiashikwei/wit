import { AggregateRoot, Entity } from '@shared/ddd';

export class EntityMapper<T extends Entity<string>> {
  toRow(entity: T): Record<string, unknown> {
    return { ...entity };
  }
}

export function snapshot(root: AggregateRoot): object {
  return { ...root };
}
