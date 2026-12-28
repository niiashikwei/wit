export interface Identified {
  id: string;
}

export abstract class Repository<T extends Identified> {
  protected readonly rows = new Map<string, T>();

  abstract save(entity: T): Promise<void>;

  async findById(id: string): Promise<T | undefined> {
    return this.rows.get(id);
  }

  async findAll(): Promise<T[]> {
    return [...this.rows.values()];
  }

  async update(id: string, patch: Partial<T>): Promise<T> {
    const current = this.rows.get(id);
    if (!current) throw new Error(`no row ${id}`);
    const next = { ...current, ...patch };
    this.rows.set(id, next);
    return next;
  }

  async remove(id: string): Promise<boolean> {
    return this.rows.delete(id);
  }
}
