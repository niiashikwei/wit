import * as path from "node:path";
import * as vscode from "vscode";

export class Dependency extends vscode.TreeItem {
  constructor(public readonly label: string, public readonly version: string, collapsible: vscode.TreeItemCollapsibleState) {
    super(label, collapsible);
    this.description = version;
  }
}

export class DepNodeProvider implements vscode.TreeDataProvider<Dependency> {
  private readonly changed = new vscode.EventEmitter<Dependency | undefined | void>();
  readonly onDidChangeTreeData = this.changed.event;

  constructor(private readonly workspaceRoot: string, private readonly read: (file: string) => Record<string, string>) {}

  refresh(): void {
    this.changed.fire();
  }

  getTreeItem(element: Dependency): vscode.TreeItem {
    return element;
  }

  getChildren(element?: Dependency): Dependency[] {
    const deps = this.read(path.join(this.workspaceRoot, element ? `node_modules/${element.label}` : "", "package.json"));
    return Object.entries(deps).map(([name, version]) => new Dependency(name, version, vscode.TreeItemCollapsibleState.Collapsed));
  }
}

export class OutlineProvider implements vscode.TreeDataProvider<number>, vscode.Disposable {
  private tree: { offset: number; label: string; children: number[] }[] = [];
  private readonly changed = new vscode.EventEmitter<number | undefined>();
  readonly onDidChangeTreeData = this.changed.event;

  getChildren(offset?: number): number[] {
    if (offset === undefined) return this.tree.filter((n) => n.offset === 0).map((n) => n.offset);
    return this.tree.find((n) => n.offset === offset)?.children ?? [];
  }

  getTreeItem(offset: number): vscode.TreeItem {
    const node = this.tree.find((n) => n.offset === offset);
    const item = new vscode.TreeItem(node?.label ?? "?", node?.children.length ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None);
    item.command = { command: "outline.reveal", title: "", arguments: [offset] };
    return item;
  }

  getParent(offset: number): number | undefined {
    throw new Error("Method not implemented.");
  }

  dispose(): void {}
}
