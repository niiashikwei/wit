export abstract class Entity<TId> {
  protected constructor(protected readonly id: TId) {}

  equals(other?: Entity<TId>): boolean {
    return !!other && other.id === this.id;
  }
}
