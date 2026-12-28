import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { Customer } from "./customer.entity";

@Injectable()
export class CustomersService {
  constructor(@InjectRepository(Customer) private readonly customers: Repository<Customer>) {}

  async register(email: string, name: string): Promise<Customer> {
    const existing = await this.customers.findOneBy({ email });
    if (existing) return existing;
    return this.customers.save(this.customers.create({ email, name }));
  }
}
