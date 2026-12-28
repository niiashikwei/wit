import axios from "axios";

// Fetches today's rate from the central bank feed.
export class FxRateService {
  async rate(from: string, to: string): Promise<number> {
    const { data } = await axios.get(`https://fx.example/api/${from}/${to}`);
    return Number(data.rate);
  }
}
