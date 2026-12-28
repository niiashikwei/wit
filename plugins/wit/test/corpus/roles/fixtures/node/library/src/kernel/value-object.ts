export abstract class ValueObject<V = unknown> {
  constructor(readonly value: V) {}
}
