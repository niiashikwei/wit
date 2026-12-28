import type { InvoiceRenderer } from "../domain/contracts";
import type { Invoice } from "../domain/model";

const fmt = (cents: number, currency: string) => `${(cents / 100).toFixed(2)} ${currency}`;

export default class HtmlInvoiceRenderer implements InvoiceRenderer {
  renderHtml(invoice: Invoice): string {
    const rows = invoice.lines.map((l) => `<tr><td>${l.text}</td><td>${fmt(l.amount.cents, l.amount.currency)}</td></tr>`).join("");
    return `<table>${rows}</table><p>Total ${fmt(invoice.total.cents, invoice.total.currency)}</p>`;
  }

  renderPdf = async (invoice: Invoice): Promise<Uint8Array> => {
    throw new Error(`PDF rendering not implemented for ${invoice.id}`);
  };

  renderText(invoice: Invoice): string {
    return invoice.lines.map((l) => `${l.text}\t${fmt(l.amount.cents, l.amount.currency)}`).join("\n");
  }
}

export class PlainTextRenderer implements InvoiceRenderer {
  renderHtml(invoice: Invoice): string {
    return `<pre>${this.renderText(invoice)}</pre>`;
  }
  async renderPdf(invoice: Invoice): Promise<Uint8Array> {
    return new TextEncoder().encode(this.renderText(invoice));
  }
  renderText(invoice: Invoice): string {
    return `${invoice.id}: ${fmt(invoice.total.cents, invoice.total.currency)}`;
  }
}
