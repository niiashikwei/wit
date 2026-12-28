import { v2 as cloudinary } from "cloudinary";
import { NotImplementedError, type MediaStore } from "../api/plugin-api";

export class CloudinaryMedia implements MediaStore {
  async upload(name: string, bytes: Uint8Array): Promise<string> {
    const res = await new Promise<{ public_id: string }>((resolve, reject) =>
      cloudinary.uploader.upload_stream({ public_id: name }, (err, out) => (err ? reject(err) : resolve(out!))).end(bytes),
    );
    return res.public_id;
  }
  url(id: string, width?: number): string {
    return cloudinary.url(id, width ? { width, crop: "scale" } : {});
  }
  async remove(id: string): Promise<void> {
    await cloudinary.uploader.destroy(id);
  }
  async transform(id: string, ops: string[]): Promise<string> {
    return cloudinary.url(id, { transformation: ops.map((o) => ({ effect: o })) });
  }
}

export class LocalDiskMedia implements MediaStore {
  constructor(private readonly dir: string, private readonly publicBase: string) {}

  async upload(name: string, bytes: Uint8Array): Promise<string> {
    const { writeFile } = await import("node:fs/promises");
    await writeFile(`${this.dir}/${name}`, bytes);
    return name;
  }

  url(id: string): string {
    return `${this.publicBase}/${encodeURIComponent(id)}`;
  }

  async remove(id: string): Promise<void> {
    const { unlink } = await import("node:fs/promises");
    await unlink(`${this.dir}/${id}`);
  }

  async transform(id: string, ops: string[]): Promise<string> {
    throw new NotImplementedError();
  }
}
