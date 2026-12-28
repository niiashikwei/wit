import nodemailer, { type Transporter } from "nodemailer";
import type { Mailer } from "../ports";

export class SmtpMailer implements Mailer {
  private readonly transport: Transporter;
  constructor(host: string, private readonly from: string) {
    this.transport = nodemailer.createTransport({ host, port: 587 });
  }

  async send(to: string, subject: string, body: string): Promise<void> {
    await this.transport.sendMail({ from: this.from, to, subject, text: body });
  }

  async sendBulk(to: string[], subject: string, body: string): Promise<void> {
    for (const address of to) await this.send(address, subject, body);
  }

  async verifyAddress(address: string): Promise<boolean> {
    throw new Error("not implemented yet");
  }
}

export class ConsoleMailer implements Mailer {
  async send(to: string, subject: string, body: string): Promise<void> {
    console.log(`mail to ${to}: ${subject}\n${body}`);
  }
  async sendBulk(to: string[], subject: string, body: string): Promise<void> {
    console.log(`mail to ${to.length} recipients: ${subject}\n${body}`);
  }
  async verifyAddress(address: string): Promise<boolean> {
    return /^[^@\s]+@[^@\s]+$/.test(address);
  }
}
