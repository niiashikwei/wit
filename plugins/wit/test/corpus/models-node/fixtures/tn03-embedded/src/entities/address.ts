import { Column } from "typeorm";

export class Address {
  @Column()
  street: string;

  @Column()
  city: string;

  @Column({ length: 10 })
  postcode: string;

  @Column()
  country: string;

  oneLine(): string {
    return [this.street, this.city, this.postcode, this.country].join(", ");
  }
}
