import { Column, Entity, OneToOne, PrimaryGeneratedColumn } from "typeorm";
import { Account } from "./account.entity";

@Entity()
export class Wallet {
  @PrimaryGeneratedColumn()
  id: number;

  @Column("bigint", { default: 0 })
  balance: string;

  @OneToOne(() => Account, (a) => a.wallet)
  account: Account;
}
