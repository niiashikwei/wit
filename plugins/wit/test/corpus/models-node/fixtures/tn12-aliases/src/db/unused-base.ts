import { Column, PrimaryColumn } from "typeorm";

export abstract class Unused {
  @PrimaryColumn()
  key: string;

  @Column()
  payload: string;
}
