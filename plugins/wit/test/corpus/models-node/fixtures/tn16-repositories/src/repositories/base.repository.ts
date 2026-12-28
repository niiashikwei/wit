import { DataSource, EntityTarget, ObjectLiteral, Repository } from "typeorm";

export abstract class BaseRepository<T extends ObjectLiteral> {
  protected readonly repo: Repository<T>;

  constructor(dataSource: DataSource, target: EntityTarget<T>) {
    this.repo = dataSource.getRepository(target);
  }

  count(): Promise<number> {
    return this.repo.count();
  }
}
