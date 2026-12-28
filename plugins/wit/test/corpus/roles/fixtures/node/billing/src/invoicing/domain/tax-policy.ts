import { IDomainService } from '../../core/ddd';

export class TaxPolicy implements IDomainService {
  rateFor(country: string): number {
    return country === 'DE' ? 0.19 : 0.2;
  }
}
