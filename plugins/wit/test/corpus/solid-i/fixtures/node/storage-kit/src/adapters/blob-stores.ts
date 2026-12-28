import { GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import type { BlobStore } from "../ports";

export class S3BlobStore implements BlobStore {
  constructor(private readonly s3: S3Client, private readonly bucket: string) {}

  async put(key: string, data: Uint8Array): Promise<void> {
    await this.s3.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: data }));
  }

  async get(key: string): Promise<Uint8Array | undefined> {
    const out = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    return out.Body ? await out.Body.transformToByteArray() : undefined;
  }

  async delete(key: string): Promise<void> {
    throw new Error("Not implemented");
  }

  async list(prefix: string): Promise<string[]> {
    const out = await this.s3.send(new ListObjectsV2Command({ Bucket: this.bucket, Prefix: prefix }));
    return (out.Contents ?? []).map((o) => o.Key ?? "").filter(Boolean);
  }
}

export class MemoryBlobStore implements BlobStore {
  private readonly blobs = new Map<string, Uint8Array>();

  async put(key: string, data: Uint8Array): Promise<void> {
    this.blobs.set(key, data.slice());
  }

  async get(key: string): Promise<Uint8Array | undefined> {
    return this.blobs.get(key);
  }

  async delete(key: string): Promise<void> {
    this.blobs.delete(key);
  }

  async list(prefix: string): Promise<string[]> {
    return [...this.blobs.keys()].filter((k) => k.startsWith(prefix)).sort();
  }
}

/** Reads a public bucket over plain HTTP; nothing can be written through it. */
export class HttpBlobStore implements BlobStore {
  constructor(private readonly baseUrl: string) {}

  async put(): Promise<void> {
    throw new Error("HttpBlobStore is read-only: put is not supported");
  }

  async get(key: string): Promise<Uint8Array | undefined> {
    const res = await fetch(`${this.baseUrl}/${encodeURIComponent(key)}`);
    return res.ok ? new Uint8Array(await res.arrayBuffer()) : undefined;
  }

  async delete(): Promise<void> {
    throw new Error("HttpBlobStore is read-only: delete is not supported");
  }

  async list(prefix: string): Promise<string[]> {
    const res = await fetch(`${this.baseUrl}?prefix=${encodeURIComponent(prefix)}`);
    return (await res.json()) as string[];
  }
}
