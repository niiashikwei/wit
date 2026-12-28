import { Injectable, Logger } from "@nestjs/common";
import type { NotificationChannel } from "../contracts/ports";
import { SmsClient } from "./sms-client";
import { MailService } from "./mail.service";

@Injectable()
export class SmsChannel implements NotificationChannel {
  constructor(private readonly sms: SmsClient) {}

  supports(kind: string): boolean {
    return kind === "sms";
  }

  async notify(userId: string, message: string): Promise<void> {
    await this.sms.send(await this.sms.numberOf(userId), message.slice(0, 160));
  }

  async notifyMany(userIds: string[], message: string): Promise<void> {
    throw new Error("Bulk SMS not implemented");
  }
}

@Injectable()
export class EmailChannel implements NotificationChannel {
  constructor(private readonly mail: MailService) {}
  supports(kind: string): boolean {
    return kind === "email";
  }
  async notify(userId: string, message: string): Promise<void> {
    await this.mail.sendTo(userId, message);
  }
  async notifyMany(userIds: string[], message: string): Promise<void> {
    await Promise.all(userIds.map((id) => this.notify(id, message)));
  }
}

@Injectable()
export class WebhookChannel implements NotificationChannel {
  private readonly log = new Logger(WebhookChannel.name);
  constructor(private readonly url: string, private readonly batching: boolean) {}

  supports(kind: string): boolean {
    return kind === "webhook";
  }

  async notify(userId: string, message: string): Promise<void> {
    await fetch(this.url, { method: "POST", body: JSON.stringify({ userId, message }) });
  }

  async notifyMany(userIds: string[], message: string): Promise<void> {
    if (!this.batching) throw new Error("batch delivery is not supported by this endpoint");
    this.log.debug(`batch of ${userIds.length}`);
    await fetch(`${this.url}/batch`, { method: "POST", body: JSON.stringify({ userIds, message }) });
  }
}
