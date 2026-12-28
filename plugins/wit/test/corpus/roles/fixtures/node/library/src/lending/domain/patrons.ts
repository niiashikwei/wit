import { Repository } from '../../kernel/repository';
import { Patron } from './patron';
import { PatronId } from './patron-id';

export interface Patrons extends Repository<Patron, PatronId> {
  withOverdueHolds(): Promise<Patron[]>;
}
