import * as vscode from "vscode";

export class File implements vscode.FileStat {
  type = vscode.FileType.File;
  ctime = Date.now();
  mtime = Date.now();
  size = 0;
  data?: Uint8Array;
  constructor(public name: string) {}
}

export class MemFS implements vscode.FileSystemProvider {
  private readonly root = new Map<string, File>();
  private readonly emitter = new vscode.EventEmitter<vscode.FileChangeEvent[]>();
  readonly onDidChangeFile = this.emitter.event;

  watch(_resource: vscode.Uri): vscode.Disposable {
    return new vscode.Disposable(() => this.emitter.dispose());
  }

  stat(uri: vscode.Uri): vscode.FileStat {
    const file = this.root.get(uri.path);
    if (!file) throw vscode.FileSystemError.FileNotFound(uri);
    return file;
  }

  readDirectory(uri: vscode.Uri): [string, vscode.FileType][] {
    const prefix = uri.path.endsWith("/") ? uri.path : `${uri.path}/`;
    return [...this.root.keys()].filter((p) => p.startsWith(prefix)).map((p) => [p.slice(prefix.length), vscode.FileType.File]);
  }

  createDirectory(uri: vscode.Uri): void {
    this.emitter.fire([{ type: vscode.FileChangeType.Created, uri }]);
  }

  readFile(uri: vscode.Uri): Uint8Array {
    const data = this.root.get(uri.path)?.data;
    if (!data) throw vscode.FileSystemError.FileNotFound(uri);
    return data;
  }

  writeFile(uri: vscode.Uri, content: Uint8Array): void {
    const file = this.root.get(uri.path) ?? new File(uri.path);
    file.data = content;
    file.size = content.byteLength;
    file.mtime = Date.now();
    this.root.set(uri.path, file);
    this.emitter.fire([{ type: vscode.FileChangeType.Changed, uri }]);
  }

  delete(uri: vscode.Uri): void {
    this.root.delete(uri.path);
    this.emitter.fire([{ type: vscode.FileChangeType.Deleted, uri }]);
  }

  rename(oldUri: vscode.Uri, newUri: vscode.Uri): void {
    const file = this.root.get(oldUri.path);
    if (!file) throw vscode.FileSystemError.FileNotFound(oldUri);
    this.root.delete(oldUri.path);
    this.root.set(newUri.path, file);
  }
}
