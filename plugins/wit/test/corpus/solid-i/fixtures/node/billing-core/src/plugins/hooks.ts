export interface BillingHooks {
  beforeCharge?(invoiceId: string): void;
  afterCharge?(invoiceId: string): void;
  onRefund(invoiceId: string): void;
}

export interface Exportable {
  exportCsv(): string;
  /** Default export to JSON lines, overridable. */
  exportJsonl(): string;
}

export class MetricsHooks implements BillingHooks {
  private charged = 0;
  afterCharge(): void {
    this.charged++;
  }
  onRefund(invoiceId: string): void {
    console.log(`refund ${invoiceId}`);
  }
}

export class AuditHooks implements BillingHooks, Exportable {
  private readonly lines: string[] = [];

  beforeCharge(invoiceId: string): void {
    this.lines.push(`charging ${invoiceId}`);
  }

  afterCharge(invoiceId: string): void {
    this.lines.push(`charged ${invoiceId}`);
  }

  onRefund(invoiceId: string): void {
    this.lines.push(`refunded ${invoiceId}`);
  }

  exportCsv(): string {
    return this.lines.map((l) => `"${l}"`).join("\n");
  }

  get exportJsonl(): () => string {
    throw new Error("not implemented");
  }
}
