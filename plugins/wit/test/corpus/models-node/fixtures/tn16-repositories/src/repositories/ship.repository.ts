import { DataSource } from "typeorm";
import { Ship } from "../entities/ship.entity";
import { BaseRepository } from "./base.repository";

export class ShipRepository extends BaseRepository<Ship> {
  constructor(dataSource: DataSource) {
    super(dataSource, Ship);
  }

  byPort(port: string): Promise<Ship[]> {
    return this.repo.createQueryBuilder("vessel").where(":port = ANY(vessel.ports)", { port }).getMany();
  }
}

export const shipRepositoryFor = (dataSource: DataSource) =>
  dataSource.getRepository(Ship).extend({
    findByName(name: string) {
      return this.findBy({ name });
    },
  });
