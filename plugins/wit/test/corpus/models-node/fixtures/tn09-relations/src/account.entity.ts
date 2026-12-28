import { Column, Entity, JoinColumn, OneToOne, PrimaryGeneratedColumn } from "typeorm";
import { Settings } from "./settings.entity";
import { Wallet } from "./wallet.entity";

@Entity()
export class Account {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ unique: true })
  handle: string;

  @OneToOne(() => Wallet, (w) => w.account, { cascade: true })
  @JoinColumn({ name: "wallet_ref" })
  wallet: Wallet;

  @OneToOne(() => Settings)
  @JoinColumn()
  settings: Settings;
}
