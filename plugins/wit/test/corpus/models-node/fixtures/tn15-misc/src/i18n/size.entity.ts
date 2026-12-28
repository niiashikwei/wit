import { Column, Entity, PrimaryGeneratedColumn } from "typeorm";

@Entity()
export class Größe {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  wert: string;
}
