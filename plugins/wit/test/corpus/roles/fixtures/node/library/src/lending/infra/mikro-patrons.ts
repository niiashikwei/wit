import { EntityRepository } from '@mikro-orm/postgresql';
import { Patron } from '../domain/patron';
import { PatronId } from '../domain/patron-id';
import { Patrons } from '../domain/patrons';

export class MikroPatrons extends EntityRepository<Patron> implements Patrons {
  async find(id: PatronId) {
    return this.findOne({ id });
  }

  async persist(patron: Patron) {
    await this.getEntityManager().persistAndFlush(patron);
  }

  async withOverdueHolds() {
    return this.findAll();
  }
}
