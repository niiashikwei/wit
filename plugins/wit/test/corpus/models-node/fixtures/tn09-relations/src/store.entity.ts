import { Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from "typeorm";
import { Account } from "./account.entity";
import { Region } from "./region.entity";

@Entity("stores")
export class Store {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => Region)
  @JoinColumn([
    { name: "region_country", referencedColumnName: "country" },
    { name: "region_code", referencedColumnName: "code" },
  ])
  region: Region;

  @ManyToOne(() => Account, { nullable: false })
  @JoinColumn({ name: "manager_handle", referencedColumnName: "handle" })
  manager: Account;
}
