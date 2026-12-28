import type { Auditable, SubscriptionStore } from "../domain/contracts";
import type { Subscription } from "../domain/model";
import type { DynamoDBDocument } from "@aws-sdk/lib-dynamodb";

export class DynamoSubscriptionStore implements SubscriptionStore, Auditable {
  private readonly trail: string[] = [];
  constructor(private readonly ddb: DynamoDBDocument, private readonly table: string) {}

  async get(id: string): Promise<Subscription | undefined> {
    const out = await this.ddb.get({ TableName: this.table, Key: { id } });
    return out.Item as Subscription | undefined;
  }

  async put(sub: Subscription): Promise<void> {
    this.record(`put ${sub.id}`);
    await this.ddb.put({ TableName: this.table, Item: sub });
  }

  async byCustomer(customerId: string): Promise<Subscription[]> {
    const out = await this.ddb.query({ TableName: this.table, IndexName: "byCustomer", KeyConditionExpression: "customerId = :c", ExpressionAttributeValues: { ":c": customerId } });
    return (out.Items ?? []) as Subscription[];
  }

  async expiringBefore(date: Date): Promise<Subscription[]> {
    throw new Error("expiringBefore needs a scan; not supported on DynamoSubscriptionStore");
  }

  auditTrail(): string[] {
    return [...this.trail];
  }

  record(event: string): void {
    this.trail.push(`${new Date().toISOString()} ${event}`);
  }
}

export class MapSubscriptionStore implements SubscriptionStore, Auditable {
  private readonly subs = new Map<string, Subscription>();

  async get(id: string): Promise<Subscription | undefined> {
    return this.subs.get(id);
  }
  async put(sub: Subscription): Promise<void> {
    this.subs.set(sub.id, sub);
  }
  async byCustomer(customerId: string): Promise<Subscription[]> {
    return [...this.subs.values()].filter((s) => s.customerId === customerId);
  }
  async expiringBefore(date: Date): Promise<Subscription[]> {
    return [...this.subs.values()].filter((s) => s.renewsAt < date);
  }
  auditTrail(): string[] {
    throw new Error("not implemented");
  }
  record(event: string): void {}
}
