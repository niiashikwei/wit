import type { Renderer, Sprite } from "../core/interfaces";

export class CanvasRenderer implements Renderer {
  private ctx!: CanvasRenderingContext2D;
  private back!: OffscreenCanvas;

  init(canvas: HTMLCanvasElement): void {
    this.ctx = canvas.getContext("2d")!;
    this.back = new OffscreenCanvas(canvas.width, canvas.height);
  }

  clear(color: string): void {
    this.ctx.fillStyle = color;
    this.ctx.fillRect(0, 0, this.back.width, this.back.height);
  }

  drawSprite(s: Sprite): void {
    this.ctx.drawImage(s.image, s.x, s.y, s.w, s.h);
  }

  drawText(text: string, x: number, y: number): void {
    this.ctx.fillText(text, x, y);
  }

  present(): void {
    this.ctx.drawImage(this.back, 0, 0);
  }

  resize(width: number, height: number): void {}
}

export class WebGLRenderer implements Renderer {
  private gl!: WebGL2RenderingContext;
  private queue: Sprite[] = [];
  init(canvas: HTMLCanvasElement): void {
    this.gl = canvas.getContext("webgl2")!;
  }
  clear(color: string): void {
    const [r, g, b] = color.match(/\w\w/g)!.map((h) => parseInt(h, 16) / 255);
    this.gl.clearColor(r!, g!, b!, 1);
    this.gl.clear(this.gl.COLOR_BUFFER_BIT);
  }
  drawSprite(sprite: Sprite): void {
    this.queue.push(sprite);
  }
  drawText(text: string, x: number, y: number): void {
    this.queue.push({ image: textToImage(text), x, y, w: text.length * 8, h: 12 });
  }
  present(): void {
    for (const s of this.queue) drawQuad(this.gl, s);
    this.queue = [];
  }
  resize(width: number, height: number): void {
    this.gl.viewport(0, 0, width, height);
  }
}

/** Used by the dedicated server, which simulates without drawing. */
export class HeadlessRenderer implements Renderer {
  init(): void {}
  clear(): void {}
  drawSprite(): void {}
  drawText(): void {}
  present(): void {}
  resize(): void {}
}

declare function textToImage(text: string): CanvasImageSource;
declare function drawQuad(gl: WebGL2RenderingContext, s: Sprite): void;
