import type { Mailer } from "../../src/ports";

export class FakeMailer implements Mailer {
  readonly sent: { to: string; subject: string }[] = [];
  async send(to: string, subject: string): Promise<void> {
    this.sent.push({ to, subject });
  }
  async sendBulk(): Promise<void> {
    throw new Error("not implemented");
  }
  async verifyAddress(): Promise<boolean> {
    throw new Error("not implemented");
  }
}
