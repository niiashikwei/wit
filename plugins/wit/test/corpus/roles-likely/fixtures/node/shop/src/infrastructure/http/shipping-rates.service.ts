export class ShippingRatesService {
  constructor(private readonly endpoint: string) {}

  async quote(postcode: string, grams: number): Promise<number> {
    const res = await fetch(`${this.endpoint}/rates?to=${postcode}&g=${grams}`);
    if (!res.ok) throw new Error(`rates: ${res.status}`);
    const body = (await res.json()) as { cents: number };
    return body.cents;
  }
}
