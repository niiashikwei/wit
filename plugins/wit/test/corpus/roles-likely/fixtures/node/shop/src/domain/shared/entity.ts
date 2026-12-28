export abstract class Entity<Id extends { equals(o: Id): boolean }> {
  protected constructor(readonly id: Id) {}

  sameAs(other: Entity<Id>): boolean {
    return this.id.equals(other.id);
  }
}
