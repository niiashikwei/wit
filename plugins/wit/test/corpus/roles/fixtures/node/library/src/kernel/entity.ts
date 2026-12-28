export abstract class Entity<Id = string> {
  constructor(readonly id: Id) {}
}
