import type { Address } from "../entities/address";

export interface EmployeeView {
  id: number;
  displayName: string;
  home: Address;
}

export class EmployeeSummary {
  constructor(
    readonly id: number,
    readonly displayName: string,
  ) {}
}
