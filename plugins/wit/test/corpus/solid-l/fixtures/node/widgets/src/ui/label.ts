import { UnsupportedOperationError, Widget } from "./widget";

export class Label extends Widget {
  override onClick(_e: MouseEvent): void {}

  override focus(): void {
    throw new UnsupportedOperationError("labels cannot take focus");
  }

  describe(): string {
    throw new UnsupportedOperationError("describe");
  }
}

export class Spacer extends Widget {
  override render(): string {
    return `<div class="spacer"></div>`;
  }

  override dispose(): void {
    // nothing to free: a spacer owns no listeners
  }
}

export class Button extends Widget {
  override render(): string {
    return super.render().replace('class="widget"', 'class="widget button"');
  }

  override bounds() {
    const b = super.bounds();
    return { ...b, h: Math.max(b.h, 32) };
  }
}
