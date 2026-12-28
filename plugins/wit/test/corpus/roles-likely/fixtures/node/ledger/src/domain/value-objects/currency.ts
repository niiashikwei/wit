export class Currency {
  constructor(readonly code: string) {
    if (!/^[A-Z]{3}$/.test(code)) throw new Error("ISO 4217 code expected");
  }
}
