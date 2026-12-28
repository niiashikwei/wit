import { Customer } from "../model/customer";
import { CustomerId } from "../model/customer-id";

export interface CustomerRepository {
  byId(id: CustomerId): Promise<Customer | undefined>;
  byEmail(email: string): Promise<Customer | undefined>;
  save(customer: Customer): Promise<void>;
}
