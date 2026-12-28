import { Injectable } from '@nestjs/common';
import { ApplicationService } from '@shared/ddd';

@Injectable()
export class PaymentAppService extends ApplicationService {
  async refund(transactionId: string) {
    return transactionId;
  }
}
