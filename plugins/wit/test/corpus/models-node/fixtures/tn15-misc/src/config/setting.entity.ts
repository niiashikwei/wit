import { Column, Entity, PrimaryColumn } from "typeorm";

@Entity()
export class Setting {
  @PrimaryColumn()
  key: string;

  @Column({ name: process.env.SETTING_VALUE_COLUMN })
  value: string;
}
