import * as vscode from "vscode";
import JSZip from "jszip";

export class ZipFileSystemProvider implements vscode.FileSystemProvider {
  private readonly emitter = new vscode.EventEmitter<vscode.FileChangeEvent[]>();
  readonly onDidChangeFile = this.emitter.event;

  constructor(private readonly zip: JSZip) {}

  watch(): vscode.Disposable {
    return new vscode.Disposable(() => undefined);
  }

  stat(uri: vscode.Uri): vscode.FileStat {
    const entry = this.zip.file(uri.path.slice(1));
    const type = entry ? vscode.FileType.File : vscode.FileType.Directory;
    return { type, ctime: 0, mtime: entry?.date.getTime() ?? 0, size: 0 };
  }

  readDirectory(uri: vscode.Uri): [string, vscode.FileType][] {
    const out: [string, vscode.FileType][] = [];
    this.zip.folder(uri.path.slice(1))?.forEach((path, file) => out.push([path, file.dir ? vscode.FileType.Directory : vscode.FileType.File]));
    return out;
  }

  async readFile(uri: vscode.Uri): Promise<Uint8Array> {
    const entry = this.zip.file(uri.path.slice(1));
    if (!entry) throw vscode.FileSystemError.FileNotFound(uri);
    return entry.async("uint8array");
  }

  createDirectory(uri: vscode.Uri): void {
    throw new Error("Method not implemented.");
  }

  writeFile(uri: vscode.Uri, content: Uint8Array, options: { create: boolean; overwrite: boolean }): void {
    throw new Error("Method not implemented.");
  }

  delete(uri: vscode.Uri): void {
    throw new Error("Method not implemented.");
  }

  rename(oldUri: vscode.Uri, newUri: vscode.Uri): void {
    throw new Error("Method not implemented.");
  }
}
