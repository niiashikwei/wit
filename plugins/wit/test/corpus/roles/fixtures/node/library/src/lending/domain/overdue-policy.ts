import { DomainService } from '../../kernel/repository';
import { Hold } from './hold';

export class OverduePolicy implements DomainService {
  isOverdue(hold: Hold, now: Date): boolean {
    return hold.till < now;
  }
}
