import axios, { AxiosInstance } from "axios";

export class PaymentGatewayService {
  private readonly http: AxiosInstance;

  constructor(baseURL: string, apiKey: string) {
    this.http = axios.create({ baseURL, headers: { Authorization: `Bearer ${apiKey}` } });
  }

  async charge(orderId: string, cents: number): Promise<string> {
    const { data } = await this.http.post("/charges", { orderId, amount: cents });
    return data.id;
  }
}
