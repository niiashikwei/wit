export type Rect = { x: number; y: number; w: number; h: number };

export class UnsupportedOperationError extends Error {}

export class Widget {
  protected focused = false;
  protected listeners: Array<(e: MouseEvent) => void> = [];

  constructor(protected readonly el: HTMLElement) {}

  render(): string {
    return `<div class="widget">${this.el.textContent ?? ""}</div>`;
  }

  onClick(e: MouseEvent): void {
    for (const l of this.listeners) l(e);
  }

  focus(): void {
    this.focused = true;
    this.el.focus();
  }

  dispose(): void {
    this.listeners = [];
    this.el.remove();
  }

  bounds(): Rect {
    const r = this.el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  }
}
