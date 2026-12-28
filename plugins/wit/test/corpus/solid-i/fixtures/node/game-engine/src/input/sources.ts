import type { InputSource } from "../core/interfaces";

export class KeyboardInput implements InputSource {
  private readonly down = new Set<string>();
  private readonly bindings = new Map<string, string>();
  constructor(target: EventTarget) {
    target.addEventListener("keydown", (e) => this.down.add((e as KeyboardEvent).code));
    target.addEventListener("keyup", (e) => this.down.delete((e as KeyboardEvent).code));
  }
  poll(): string[] {
    return [...this.bindings].filter(([, key]) => this.down.has(key)).map(([action]) => action);
  }
  bind(action: string, button: string): void {
    this.bindings.set(action, button);
  }
  unbind(action: string): void {
    this.bindings.delete(action);
  }
}

export class GamepadInput implements InputSource {
  private readonly defaults: Record<string, number> = { jump: 0, fire: 1, pause: 9 };

  poll(): string[] {
    const pad = navigator.getGamepads()[0];
    if (!pad) return [];
    return Object.entries(this.defaults).filter(([, i]) => pad.buttons[i]?.pressed).map(([action]) => action);
  }

  bind(action: string, button: string): void {
    throw new Error("Rebinding gamepad buttons is not implemented");
  }

  unbind(action: string): void {
    throw new Error("Rebinding gamepad buttons is not implemented");
  }
}
