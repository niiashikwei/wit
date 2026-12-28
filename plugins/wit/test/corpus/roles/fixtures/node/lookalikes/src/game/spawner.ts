import { Component, Entity, Vector } from 'excalibur';

export class Velocity extends Component {
  constructor(public v: Vector) {
    super();
  }
}

export class Spawner extends Entity {
  every = 1000;
}
