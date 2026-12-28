import { Injectable } from '@nestjs/common';
import { ICommand, ofType, Saga } from '@nestjs/cqrs';
import { Observable, map } from 'rxjs';
import { OrderPlacedEvent } from '../domain/events/order-placed.event';

@Injectable()
export class OrderSaga {
  @Saga()
  placed = (events$: Observable<unknown>): Observable<ICommand> =>
    events$.pipe(ofType(OrderPlacedEvent), map(() => ({}) as ICommand));
}
