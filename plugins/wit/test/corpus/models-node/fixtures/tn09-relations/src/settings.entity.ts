import { Column, Entity, PrimaryGeneratedColumn } from "typeorm";

@Entity({ name: "account_settings" })
export class Settings {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ default: "en" })
  locale: string;

  @Column({ name: "dark_mode", default: false })
  darkMode: boolean;
}
