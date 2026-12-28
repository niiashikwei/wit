export interface Sprite { image: CanvasImageSource; x: number; y: number; w: number; h: number }

export interface Renderer {
  init(canvas: HTMLCanvasElement): void;
  clear(color: string): void;
  drawSprite(sprite: Sprite): void;
  drawText(text: string, x: number, y: number): void;
  present(): void;
  resize(width: number, height: number): void;
}

export interface AudioBackend {
  load(name: string, url: string): Promise<void>;
  play(name: string, loop?: boolean): void;
  stop(name: string): void;
  setVolume(volume: number): void;
}

export interface InputSource {
  poll(): string[];
  bind(action: string, button: string): void;
  unbind(action: string): void;
}

export interface Serializer<T> {
  serialize(value: T): Uint8Array;
  deserialize(bytes: Uint8Array): T;
}

export type Body = { id: number; x: number; y: number; vx: number; vy: number };
export type Hit = { body: Body; distance: number };

export interface Physics {
  step(dt: number): void;
  addBody(body: Body): void;
  removeBody(id: number): void;
  raycast(x: number, y: number, dx: number, dy: number): Hit | null;
}

export interface SaveStorage {
  load(slot: string): Promise<string | null>;
  save(slot: string, data: string): Promise<void>;
  delete(slot: string): Promise<void>;
  keys(): Promise<string[]>;
}
