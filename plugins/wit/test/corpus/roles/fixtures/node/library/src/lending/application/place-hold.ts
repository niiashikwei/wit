import { UseCase } from '../../kernel/repository';
import { Patrons } from '../domain/patrons';

export type PlaceHoldInput = { patronId: string; bookId: string };

export class PlaceHold implements UseCase<PlaceHoldInput, void> {
  constructor(private readonly patrons: Patrons) {}

  async run(input: PlaceHoldInput): Promise<void> {
    void input;
  }
}
