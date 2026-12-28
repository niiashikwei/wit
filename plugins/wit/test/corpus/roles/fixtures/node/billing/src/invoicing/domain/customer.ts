import * as ddd from '../../core/ddd';

export class Customer extends ddd.AggregateRoot<{ name: string; vatId?: string }> {
  rename(name: string) {
    this.props.name = name;
  }
}
