import { Pool } from 'pg';
import { ITransactionRepository } from '../domain/transaction.repository';
import { Transaction } from '../domain/transaction.aggregate';

export class PgTransactionRepository implements ITransactionRepository {
  constructor(private readonly pool: Pool) {}

  async byCard(last4: string): Promise<Transaction[]> {
    const { rows } = await this.pool.query('select * from tx where last4 = $1', [last4]);
    return rows;
  }
}
