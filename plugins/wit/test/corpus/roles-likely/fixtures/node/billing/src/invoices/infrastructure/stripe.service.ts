import { HttpService } from "@nestjs/axios";
import { Injectable } from "@nestjs/common";
import { firstValueFrom } from "rxjs";

@Injectable()
export class StripeService {
  constructor(private readonly http: HttpService) {}

  async createPaymentLink(invoiceId: string, cents: number): Promise<string> {
    const res = await firstValueFrom(this.http.post("https://api.stripe.example/v1/payment_links", { invoiceId, cents }));
    return res.data.url;
  }
}
