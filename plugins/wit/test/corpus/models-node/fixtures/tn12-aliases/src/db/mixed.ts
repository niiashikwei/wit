import { Entity, PrimaryGeneratedColumn } from "typeorm";
import { Column } from "./fake-column";

@Entity("mixed")
export class Mixed {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  notReally: string;
}
