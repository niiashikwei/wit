import { Aggregate, Fail, Ok, Result } from 'types-ddd';

export interface CarProps {
  plate: string;
  seats: number;
}

export class Car extends Aggregate<CarProps> {
  private constructor(props: CarProps) {
    super(props);
  }

  static create(props: CarProps): Result<Car> {
    if (props.seats < 1) return Fail('a car has seats');
    return Ok(new Car(props));
  }
}
