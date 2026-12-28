import { DomainService } from '@/shared/ddd';
import { Booking } from './booking';

export class RentalPricing extends DomainService {
  quote(booking: Booking): number {
    return booking ? 100 : 0;
  }
}
