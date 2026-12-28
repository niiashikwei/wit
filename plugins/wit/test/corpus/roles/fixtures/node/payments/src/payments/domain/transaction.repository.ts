import { IRepository } from '@shared/ddd';
import { Transaction } from './transaction.aggregate';

export interface ITransactionRepository extends IRepository<Transaction> {
  byCard(last4: string): Promise<Transaction[]>;
}
