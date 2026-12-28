import { Injectable } from "@nestjs/common";
import got from "got";

@Injectable()
export class ExchangeRatesService {
  async rate(from: string, to: string): Promise<number> {
    const body = await got(`https://rates.example/latest?base=${from}`).json<{ rates: Record<string, number> }>();
    return body.rates[to] ?? 1;
  }
}
