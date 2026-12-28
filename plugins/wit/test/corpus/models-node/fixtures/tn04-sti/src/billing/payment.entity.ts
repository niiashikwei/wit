import { ChildEntity, Column, Entity, PrimaryGeneratedColumn, TableInheritance } from "typeorm";

@Entity("payments")
@TableInheritance({ column: { type: "varchar", name: "type" } })
export abstract class Payment {
  @PrimaryGeneratedColumn()
  id: number;

  @Column("int")
  amount: number;
}

@ChildEntity()
export class CardPayment extends Payment {
  @Column()
  last4: string;
}

@ChildEntity()
export class BankPayment extends Payment {
  @Column()
  iban: string;
}

export class PaymentFactory {
  static card(amount: number, last4: string): CardPayment {
    const p = new CardPayment();
    p.amount = amount;
    p.last4 = last4;
    return p;
  }
}
