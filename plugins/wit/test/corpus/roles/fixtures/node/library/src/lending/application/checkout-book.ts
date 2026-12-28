import { CommandHandler } from '@nestjs/cqrs';

export class CheckoutBook {
  constructor(readonly patronId: string, readonly bookId: string) {}
}

@CommandHandler(CheckoutBook)
export class CheckoutBookHandler {
  async execute(command: CheckoutBook) {
    return command.bookId;
  }
}
