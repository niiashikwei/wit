import { Column, Entity, PrimaryGeneratedColumn } from "typeorm";
import { Address } from "./address";
import { Name } from "./name";

@Entity()
export class Employee {
  @PrimaryGeneratedColumn()
  id: number;

  @Column(() => Name)
  name: Name;

  @Column(() => Address)
  home: Address;

  @Column(() => Address, { prefix: "work" })
  office: Address;

  @Column()
  salary: number;
}
