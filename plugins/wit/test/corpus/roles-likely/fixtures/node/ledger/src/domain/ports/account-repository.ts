import { Account } from "../entities/account";
import { AccountId } from "../value-objects/ids";

export interface AccountRepository {
  get(id: AccountId): Promise<Account>;
  save(account: Account): Promise<void>;
}
