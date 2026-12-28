import { Column, Entity, PrimaryGeneratedColumn } from "typeorm";
import { Address } from "./address";

export class Contact {
  @Column()
  email: string;

  @Column()
  phone: string;
}

@Entity("suppliers")
export class Supplier {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column()
  company: string;

  @Column((type) => Address)
  address: Address;

  @Column(() => Contact, { prefix: "contact" })
  primaryContact: Contact;
}
