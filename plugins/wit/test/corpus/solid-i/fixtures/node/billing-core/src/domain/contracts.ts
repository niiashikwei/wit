import type { Invoice, Money, Plan, Subscription } from "./model";

export interface TaxCalculator {
  rateFor(country: string, region?: string): number;
  taxOn(amount: Money, country: string): Money;
  validateVatId(vatId: string): Promise<boolean>;
}

export interface InvoiceRenderer {
  renderHtml(invoice: Invoice): string;
  renderPdf(invoice: Invoice): Promise<Uint8Array>;
  renderText(invoice: Invoice): string;
}

export interface SubscriptionStore {
  get(id: string): Promise<Subscription | undefined>;
  put(sub: Subscription): Promise<void>;
  byCustomer(customerId: string): Promise<Subscription[]>;
  expiringBefore(date: Date): Promise<Subscription[]>;
}

export interface Auditable {
  auditTrail(): string[];
  record(event: string): void;
}

export interface PlanCatalog {
  all(): Plan[];
  byId(id: string): Plan | undefined;
  upgradeOptions(id: string): Plan[];
  archive(id: string): void;
}

export interface CurrencyConverter {
  convert(amount: Money, to: string): Promise<Money>;
  supported(): string[];
  historical(amount: Money, to: string, on: Date): Promise<Money>;
}

export interface DunningPolicy {
  nextAttempt(failures: number, lastAttempt: Date): Date | null;
  notifyCustomer(sub: Subscription, failures: number): Promise<void>;
  shouldCancel(failures: number): boolean;
}
