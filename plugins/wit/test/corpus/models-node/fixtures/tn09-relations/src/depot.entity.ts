import { Entity, ManyToOne, PrimaryGeneratedColumn } from "typeorm";
import { Region } from "./region.entity";

@Entity("depots")
export class Depot {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => Region)
  region: Region;
}
