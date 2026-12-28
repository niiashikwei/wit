import { Clone, Repository } from 'nodegit';

export class BareRepository extends Repository {
  static async mirror(url: string, path: string) {
    return Clone.clone(url, path, { bare: 1 });
  }
}
