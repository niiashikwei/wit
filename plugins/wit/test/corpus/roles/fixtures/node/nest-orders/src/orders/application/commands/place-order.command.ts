import { ICommand } from '@nestjs/cqrs';

export class PlaceOrderCommand implements ICommand {
  constructor(public readonly customerId: string, public readonly skus: string[]) {}
}
