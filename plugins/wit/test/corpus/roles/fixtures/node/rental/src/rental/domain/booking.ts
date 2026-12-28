import { Entity } from 'types-ddd';

interface BookingProps {
  carId: string;
  from: Date;
  to: Date;
}

export class Booking extends Entity<BookingProps> {}

export class BookingCreated {
  constructor(readonly bookingId: string) {}
}
