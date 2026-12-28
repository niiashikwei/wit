import got from "got";

export class BankFeedService {
  constructor(private readonly token: string) {}

  transactionsSince(since: Date) {
    return got
      .get("https://bank.example/v2/transactions", { searchParams: { since: since.toISOString() }, headers: { authorization: this.token } })
      .json<{ id: string; amount: number }[]>();
  }
}
