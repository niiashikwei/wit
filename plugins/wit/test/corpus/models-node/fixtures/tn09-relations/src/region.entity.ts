import { Column, Entity, PrimaryColumn } from "typeorm";

@Entity("regions")
export class Region {
  @PrimaryColumn({ length: 2 })
  country: string;

  @PrimaryColumn({ length: 8 })
  code: string;

  @Column()
  label: string;
}
