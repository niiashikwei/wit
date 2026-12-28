import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique } from "typeorm";
import { Brand } from "./brand.entity";

@Entity({ name: "products", schema: "catalog" })
@Index(["sku"])
@Unique("uq_products_sku", ["sku"])
export class Product {
  @PrimaryGeneratedColumn({ name: "product_id" })
  id!: number;

  @Column({ name: "sku", length: 32 })
  sku!: string;

  @Column("varchar", { name: "display_name", length: 200 })
  name!: string;

  @Column({ type: "numeric", precision: 10, scale: 2, name: "unit_price" })
  price!: string;

  @Column({ name: "is_active", default: true })
  active!: boolean;

  @ManyToOne(() => Brand, { onDelete: "SET NULL", nullable: true })
  @JoinColumn({ name: "brand_id" })
  brand?: Brand;
}
