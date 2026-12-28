export class CustomerRepository {
  private readonly rows = new Map<string, { name: string }>();

  get(id: string) {
    return this.rows.get(id);
  }
}

export interface OrderRepositoryLike {
  get(id: string): unknown;
}
