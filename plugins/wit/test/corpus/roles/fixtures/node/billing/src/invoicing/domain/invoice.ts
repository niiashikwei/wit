import { AggregateRoot, Entity, ValueObject } from '../../core/ddd';

interface InvoiceProps {
  number: InvoiceNumber;
  lines: InvoiceLine[];
}

interface InvoiceLineProps {
  description: string;
  cents: number;
}

export class InvoiceNumber extends ValueObject<{ value: string }> {
  get value() {
    return this.props.value;
  }
}

export class InvoiceLine extends Entity<InvoiceLineProps> {}

export class Invoice extends AggregateRoot<InvoiceProps> {
  total(): number {
    return this.props.lines.reduce((a, l) => a + l['props'].cents, 0);
  }
}
