import { Column, Entity, PrimaryGeneratedColumn } from "typeorm";

export interface ShipSpecs {
  length: number;
  beam: number;
}

@Entity()
export class Ship {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  name: string;

  @Column("simple-array")
  ports: string[];

  @Column("simple-json")
  specs: ShipSpecs;
}
