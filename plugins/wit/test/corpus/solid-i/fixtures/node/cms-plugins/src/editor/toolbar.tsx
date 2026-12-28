import React from "react";

export interface ToolbarAction {
  label(): string;
  enabled(selection: string): boolean;
  run(selection: string): string;
  shortcut(): string;
}

export class BoldAction implements ToolbarAction {
  label(): string {
    return "Bold";
  }
  enabled(selection: string): boolean {
    return selection.length > 0;
  }
  run(selection: string): string {
    return `**${selection}**`;
  }
  shortcut(): string {
    return "Mod-b";
  }
}

export class LinkAction implements ToolbarAction {
  label(): string {
    return "Link";
  }

  enabled(selection: string): boolean {
    return /\S/.test(selection);
  }

  run(selection: string): string {
    return `[${selection}](${prompt("URL") ?? ""})`;
  }

  shortcut(): string {
    throw new Error("not implemented");
  }
}

export function Toolbar({ actions, selection }: { actions: ToolbarAction[]; selection: string }) {
  return (
    <div className="toolbar">
      {actions.map((a) => (
        <button key={a.label()} disabled={!a.enabled(selection)} title="throw new Error('not implemented')">
          {a.label()}
        </button>
      ))}
    </div>
  );
}
