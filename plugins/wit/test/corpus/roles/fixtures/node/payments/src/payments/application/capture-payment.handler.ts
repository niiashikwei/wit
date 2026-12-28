import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';

export class CapturePayment {
  constructor(readonly transactionId: string) {}
}

@CommandHandler(CapturePayment)
export class CapturePaymentHandler implements ICommandHandler<CapturePayment> {
  async execute(command: CapturePayment) {
    return command.transactionId;
  }
}
