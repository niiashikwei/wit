import { Column, Entity, OneToMany, PrimaryGeneratedColumn } from "typeorm";
import { Order } from "./order.entity";

@Entity({ name: "customers" })
export class Customer {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: "email_address", unique: true })
  email!: string;

  @Column({ nullable: true })
  phone?: string;

  @OneToMany(() => Order, (o) => o.customer)
  orders!: Order[];
}
