import { Column, Entity, OneToMany, PrimaryGeneratedColumn } from "typeorm";
import { Product } from "./product.entity";

@Entity("brands", { schema: "catalog" })
export class Brand {
  @PrimaryGeneratedColumn("increment", { name: "brand_id" })
  id!: number;

  @Column({ name: "brand_name" })
  name!: string;

  @OneToMany(() => Product, (p) => p.brand)
  products!: Product[];
}
