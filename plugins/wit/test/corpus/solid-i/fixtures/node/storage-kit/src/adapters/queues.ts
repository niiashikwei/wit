import { DeleteMessageCommand, ReceiveMessageCommand, SendMessageCommand, SQSClient, GetQueueAttributesCommand } from "@aws-sdk/client-sqs";
import type { JobQueue } from "../ports";

export class SqsJobQueue<T> implements JobQueue<T> {
  constructor(private readonly sqs: SQSClient, private readonly url: string) {}

  async enqueue(item: T): Promise<void> {
    await this.sqs.send(new SendMessageCommand({ QueueUrl: this.url, MessageBody: JSON.stringify(item) }));
  }

  async dequeue(): Promise<T | undefined> {
    const out = await this.sqs.send(new ReceiveMessageCommand({ QueueUrl: this.url, MaxNumberOfMessages: 1 }));
    const msg = out.Messages?.[0];
    if (!msg) return undefined;
    await this.sqs.send(new DeleteMessageCommand({ QueueUrl: this.url, ReceiptHandle: msg.ReceiptHandle }));
    return JSON.parse(msg.Body ?? "null") as T;
  }

  async peek(): Promise<T | undefined> {
    throw new Error("peek is not supported by SQS");
  }

  async size(): Promise<number> {
    const out = await this.sqs.send(new GetQueueAttributesCommand({ QueueUrl: this.url, AttributeNames: ["ApproximateNumberOfMessages"] }));
    return Number(out.Attributes?.ApproximateNumberOfMessages ?? 0);
  }
}

export class ArrayQueue<T> implements JobQueue<T> {
  private readonly items: T[] = [];
  async enqueue(item: T): Promise<void> {
    this.items.push(item);
  }
  async dequeue(): Promise<T | undefined> {
    return this.items.shift();
  }
  async peek(): Promise<T | undefined> {
    return this.items[0];
  }
  async size(): Promise<number> {
    return this.items.length;
  }
}

/** Shared bookkeeping; subclasses decide where jobs live. */
export abstract class BaseQueue<T> implements JobQueue<T> {
  protected processed = 0;
  abstract enqueue(item: T): Promise<void>;
  abstract dequeue(): Promise<T | undefined>;

  async peek(): Promise<T | undefined> {
    const item = await this.dequeue();
    if (item !== undefined) await this.enqueue(item);
    return item;
  }

  async size(): Promise<number> {
    throw new Error("not implemented");
  }
}

export class PriorityJobQueue<T extends { priority: number }> extends BaseQueue<T> {
  private readonly heap: T[] = [];
  async enqueue(item: T): Promise<void> {
    this.heap.push(item);
    this.heap.sort((a, b) => b.priority - a.priority);
  }
  async dequeue(): Promise<T | undefined> {
    this.processed++;
    return this.heap.shift();
  }
  override async size(): Promise<number> {
    return this.heap.length;
  }
}
