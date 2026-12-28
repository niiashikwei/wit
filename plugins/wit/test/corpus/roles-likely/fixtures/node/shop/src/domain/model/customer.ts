import { CustomerId } from "./customer-id";

export class Customer {
  constructor(
    readonly id: CustomerId,
    private name: string,
    private email: string,
  ) {}

  rename(name: string): void {
    this.name = name.trim();
  }

  changeEmail(email: string): void {
    if (!email.includes("@")) throw new Error("invalid email");
    this.email = email;
  }
}
