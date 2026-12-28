import { Column, Entity as OrmEntity, PrimaryColumn } from 'typeorm';
import { Entity } from '@shared/ddd';

@OrmEntity('refunds')
export class Refund extends Entity<string> {
  @PrimaryColumn()
  declare id: string;

  @Column('int')
  cents!: number;
}
