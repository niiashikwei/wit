from abc import ABC, abstractmethod
from typing import Optional

from bank.shared.ddd import Repository

from .domain import Account, AccountNumber


class AccountRepository(Repository[Account], ABC):
    @abstractmethod
    def by_owner(self, owner_id: str) -> list[Account]: ...


class SqlAccountRepository(AccountRepository):
    def __init__(self, session):
        self.session = session

    def get(self, id: AccountNumber) -> Optional[Account]:
        return self.session.get(Account, id)

    def by_owner(self, owner_id: str) -> list[Account]:
        return []
