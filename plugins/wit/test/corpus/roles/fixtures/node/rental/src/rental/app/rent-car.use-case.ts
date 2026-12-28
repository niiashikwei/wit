import { IUseCase, Result } from 'types-ddd';

export interface RentCarDto {
  carId: string;
  days: number;
}

export class RentCarUseCase implements IUseCase<RentCarDto, Result<void>> {
  async execute(dto: RentCarDto): Promise<Result<void>> {
    return dto as never;
  }
}
