import * as vscode from "vscode";

export class SnippetCompletionProvider implements vscode.CompletionItemProvider {
  constructor(private readonly snippets: Record<string, string>) {}

  provideCompletionItems(document: vscode.TextDocument, position: vscode.Position): vscode.CompletionItem[] {
    const prefix = document.lineAt(position).text.slice(0, position.character).trim();
    return Object.keys(this.snippets)
      .filter((k) => k.startsWith(prefix))
      .map((k) => {
        const item = new vscode.CompletionItem(k, vscode.CompletionItemKind.Snippet);
        item.insertText = new vscode.SnippetString(this.snippets[k]);
        return item;
      });
  }

  resolveCompletionItem(item: vscode.CompletionItem): vscode.CompletionItem {
    item.documentation = new vscode.MarkdownString(`Inserts \`${item.label}\``);
    return item;
  }
}

export class WordHoverProvider implements vscode.HoverProvider {
  provideHover(document: vscode.TextDocument, position: vscode.Position): vscode.Hover | undefined {
    const range = document.getWordRangeAtPosition(position);
    if (!range) return undefined;
    return new vscode.Hover(`**${document.getText(range)}**`);
  }
}

export class TodoCodeLensProvider implements vscode.CodeLensProvider {
  private readonly regex = /TODO\((\w+)\)/g;

  provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
    const lenses: vscode.CodeLens[] = [];
    const text = document.getText();
    for (const m of text.matchAll(this.regex)) {
      const at = document.positionAt(m.index ?? 0);
      lenses.push(new vscode.CodeLens(new vscode.Range(at, at), { title: `assigned to ${m[1]}`, command: "" }));
    }
    return lenses;
  }

  resolveCodeLens(codeLens: vscode.CodeLens, token: vscode.CancellationToken): vscode.CodeLens {
    throw new Error("Method not implemented.");
  }
}

export class RakeTaskProvider implements vscode.TaskProvider {
  constructor(private readonly root: string) {}

  provideTasks(): vscode.Task[] {
    const def = { type: "rake", task: "default" };
    return [new vscode.Task(def, vscode.TaskScope.Workspace, "default", "rake", new vscode.ShellExecution("rake", { cwd: this.root }))];
  }

  resolveTask(_task: vscode.Task): vscode.Task | undefined {
    return undefined;
  }
}

export class ReadonlyMemento implements vscode.Memento {
  constructor(private readonly values: Map<string, unknown>) {}

  keys(): readonly string[] {
    return [...this.values.keys()];
  }

  get<T>(key: string, defaultValue?: T): T | undefined {
    return (this.values.has(key) ? this.values.get(key) : defaultValue) as T | undefined;
  }

  update(key: string, value: unknown): Thenable<void> {
    throw new Error("ReadonlyMemento: update is not supported");
  }
}

export class StatusBarTerminal implements vscode.Pseudoterminal {
  private readonly writeEmitter = new vscode.EventEmitter<string>();
  readonly onDidWrite = this.writeEmitter.event;
  private line = "";

  open(): void {
    this.writeEmitter.fire("Type and press enter to echo the text\r\n\r\n");
  }

  close(): void {}

  handleInput(data: string): void {
    if (data === "\r") {
      this.writeEmitter.fire(`\r\necho: "${this.line}"\r\n\n`);
      this.line = "";
      return;
    }
    this.line += data;
    this.writeEmitter.fire(data);
  }
}

export class DisposableStore implements vscode.Disposable {
  private readonly items = new Set<vscode.Disposable>();
  add<T extends vscode.Disposable>(d: T): T {
    this.items.add(d);
    return d;
  }
  dispose(): void {
    for (const d of this.items) d.dispose();
    this.items.clear();
  }
}

export class PreviewSerializer implements vscode.WebviewPanelSerializer {
  constructor(private readonly render: (panel: vscode.WebviewPanel, state: unknown) => void) {}
  async deserializeWebviewPanel(panel: vscode.WebviewPanel, state: unknown): Promise<void> {
    this.render(panel, state);
  }
}
