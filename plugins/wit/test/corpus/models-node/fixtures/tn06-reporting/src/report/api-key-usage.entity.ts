import { Column, Entity, PrimaryGeneratedColumn } from "typeorm";

@Entity()
export class APIKeyUsage {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  route: string;
}
