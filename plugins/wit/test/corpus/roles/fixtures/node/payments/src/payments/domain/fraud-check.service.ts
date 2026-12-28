import { Injectable } from '@nestjs/common';
import { DomainService } from '@shared/ddd';
import { Transaction } from './transaction.aggregate';

@Injectable()
export class FraudCheck extends DomainService {
  suspicious(tx: Transaction): boolean {
    return tx.id.startsWith('x');
  }
}
