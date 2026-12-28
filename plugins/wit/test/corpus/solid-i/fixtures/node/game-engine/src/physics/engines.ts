import type { Body, Hit, Physics } from "../core/interfaces";
import * as planck from "planck";

export class Box2DPhysics implements Physics {
  private readonly world = planck.World({ gravity: planck.Vec2(0, -10) });
  private readonly bodies = new Map<number, planck.Body>();
  step(dt: number): void {
    this.world.step(dt);
  }
  addBody(body: Body): void {
    this.bodies.set(body.id, this.world.createDynamicBody(planck.Vec2(body.x, body.y)));
  }
  removeBody(id: number): void {
    const b = this.bodies.get(id);
    if (b) this.world.destroyBody(b);
    this.bodies.delete(id);
  }
  raycast(x: number, y: number, dx: number, dy: number): Hit | null {
    let hit: Hit | null = null;
    this.world.rayCast(planck.Vec2(x, y), planck.Vec2(x + dx, y + dy), (fixture, _p, _n, fraction) => {
      hit = { body: { id: 0, x, y, vx: 0, vy: 0 }, distance: fraction };
      return fraction;
    });
    return hit;
  }
}

export class SimplePhysics implements Physics {
  private readonly bodies: Body[] = [];

  step(dt: number): void {
    for (const b of this.bodies) {
      b.vy -= 9.8 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
    }
  }

  addBody(body: Body): void {
    this.bodies.push(body);
  }

  removeBody(id: number): void {
    const i = this.bodies.findIndex((b) => b.id === id);
    if (i >= 0) this.bodies.splice(i, 1);
  }

  raycast(): Hit | null {
    throw new Error("raycast is not implemented in SimplePhysics");
  }
}
